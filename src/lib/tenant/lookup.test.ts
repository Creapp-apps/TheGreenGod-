import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { PLATFORM_TENANT_ID } from "./constants";
import { createHostCache } from "./host-cache";
import type { HostConfig } from "./host";
import { resolveHost } from "./lookup";

const cfg: HostConfig = { rootDomain: "miong.com.ar", platformHost: "app.miong.com.ar", devTenantSlug: null, production: true };
type Result = { data: unknown; error: { message: string } | null };

// Cliente simulado: cada tabla devuelve el resultado configurado; registra tablas y filtros usados.
function fakeClient(results: Record<string, Result>) {
  const calls: { table: string; filters: [string, unknown][] }[] = [];
  const from = vi.fn((table: string) => {
    const call = { table, filters: [] as [string, unknown][] };
    calls.push(call);
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "not", "is", "in"]) b[m] = (...a: unknown[]) => (call.filters.push([m, a]), b);
    b.maybeSingle = () => Promise.resolve(results[table] ?? { data: null, error: null });
    return b;
  });
  return { client: { from } as unknown as SupabaseClient<Database>, from, calls };
}
const mkCache = () => createHostCache({ ttlMs: 30_000, negativeTtlMs: 5_000, maxEntries: 100 });
const ong = { id: "a-id", slug: "ong-a", name: "ONG A", status: "active" };

describe("resolveHost", () => {
  let cache: ReturnType<typeof mkCache>;
  beforeEach(() => (cache = mkCache()));

  test("plataforma no consulta la base", async () => {
    const { client, from } = fakeClient({});
    await expect(resolveHost("APP.miong.com.ar:443", cfg, { cache, client })).resolves.toEqual({ kind: "platform", host: "app.miong.com.ar" });
    expect(from).not.toHaveBeenCalled();
  });

  test("host inválido o desconocido → not_found sin consultar", async () => {
    const { client, from } = fakeClient({});
    await expect(resolveHost(null, cfg, { cache, client })).resolves.toEqual({ kind: "not_found" });
    await expect(resolveHost("www.miong.com.ar", cfg, { cache, client })).resolves.toEqual({ kind: "not_found" });
    expect(from).not.toHaveBeenCalled();
  });

  test("subdominio de ONG activa → tenant, y queda en caché", async () => {
    const { client, from } = fakeClient({ tenants: { data: ong, error: null } });
    const r = await resolveHost("ong-a.miong.com.ar", cfg, { cache, client });
    expect(r).toEqual({ kind: "tenant", tenant: { id: "a-id", slug: "ong-a", name: "ONG A", host: "ong-a.miong.com.ar" } });
    await resolveHost("ong-a.miong.com.ar", cfg, { cache, client });
    expect(from).toHaveBeenCalledTimes(1);
  });

  test("la consulta de subdominio exige activa y excluye _platform", async () => {
    const { client, calls } = fakeClient({ tenants: { data: ong, error: null } });
    await resolveHost("ong-a.miong.com.ar", cfg, { cache, client });
    const f = calls[0].filters;
    expect(f).toContainEqual(["eq", ["slug", "ong-a"]]);
    expect(f).toContainEqual(["in", ["status", ["active", "suspended", "cancelled"]]]);
    expect(f).not.toContainEqual(["in", ["status", expect.arrayContaining(["provisioning"])]]);
    expect(f).toContainEqual(["neq", ["id", PLATFORM_TENANT_ID]]);
  });

  test("ONG suspendida o cancelada (subdominio y dominio propio) → inactive con su nombre, y se cachea ligada a la ONG", async () => {
    for (const status of ["suspended", "cancelled"]) {
      const c = mkCache();
      const { client } = fakeClient({ tenants: { data: { ...ong, status }, error: null } });
      const r = await resolveHost("ong-a.miong.com.ar", cfg, { cache: c, client });
      expect(r).toEqual({ kind: "inactive", tenant: { id: "a-id", slug: "ong-a", name: "ONG A", host: "ong-a.miong.com.ar" } });
      c.invalidateTenant("a-id");
      expect(c.get("ong-a.miong.com.ar")).toBeUndefined();
      const d = fakeClient({ tenant_domains: { data: { hostname: "ong.org", tenants: { ...ong, status } }, error: null } });
      await expect(resolveHost("ong.org", cfg, { cache: mkCache(), client: d.client })).resolves.toMatchObject({ kind: "inactive" });
    }
  });

  test("ONG en provisioning (o estado desconocido) → not_found, igual que un host inexistente", async () => {
    // el filtro de la consulta no la trae; aunque una fila la trajera, el estado no se sirve
    const prov = fakeClient({ tenants: { data: { ...ong, status: "provisioning" }, error: null } });
    const none = fakeClient({});
    const a = await resolveHost("ong-a.miong.com.ar", cfg, { cache: mkCache(), client: prov.client });
    const b = await resolveHost("nadie.miong.com.ar", cfg, { cache: mkCache(), client: none.client });
    expect(a).toEqual(b);
    const dom = fakeClient({ tenant_domains: { data: { hostname: "ong.org", tenants: { ...ong, status: "provisioning" } }, error: null } });
    await expect(resolveHost("ong.org", cfg, { cache: mkCache(), client: dom.client })).resolves.toEqual({ kind: "not_found" });
  });

  test("subdominio de ONG inexistente → not_found", async () => {
    const { client } = fakeClient({});
    await expect(resolveHost("ong-c.miong.com.ar", cfg, { cache, client })).resolves.toEqual({ kind: "not_found" });
  });

  test("dominio propio verificado → tenant; exige verified_at y ONG activa", async () => {
    const { client, calls } = fakeClient({ tenant_domains: { data: { hostname: "ong.org", tenants: ong }, error: null } });
    const r = await resolveHost("ong.org", cfg, { cache, client });
    expect(r).toEqual({ kind: "tenant", tenant: { id: "a-id", slug: "ong-a", name: "ONG A", host: "ong.org" } });
    expect(calls[0].table).toBe("tenant_domains");
    expect(calls[0].filters).toContainEqual(["eq", ["hostname", "ong.org"]]);
    expect(calls[0].filters).toContainEqual(["not", ["verified_at", "is", null]]);
    expect(calls[0].filters).toContainEqual(["eq", ["status", "verified"]]);
    expect(calls[0].filters).toContainEqual(["in", ["tenants.status", ["active", "suspended", "cancelled"]]]);
  });

  test("dominio propio sin fila → not_found", async () => {
    const { client } = fakeClient({});
    await expect(resolveHost("nada.org", cfg, { cache, client })).resolves.toEqual({ kind: "not_found" });
  });

  test("slug viejo → redirect al slug actual (sin path)", async () => {
    const { client } = fakeClient({ tenant_slug_redirects: { data: { tenant_id: "a-id", tenants: { slug: "ong-nueva", status: "active" } }, error: null } });
    await expect(resolveHost("ong-vieja.miong.com.ar", cfg, { cache, client })).resolves.toEqual({
      kind: "redirect",
      location: "https://ong-nueva.miong.com.ar",
    });
  });

  test("la redirección en caché queda ligada a su ONG: invalidateTenant la borra", async () => {
    const { client } = fakeClient({ tenant_slug_redirects: { data: { tenant_id: "a-id", tenants: { slug: "ong-nueva", status: "active" } }, error: null } });
    await resolveHost("ong-vieja.miong.com.ar", cfg, { cache, client });
    expect(cache.get("ong-vieja.miong.com.ar")).toMatchObject({ kind: "redirect" });
    cache.invalidateTenant("a-id");
    expect(cache.get("ong-vieja.miong.com.ar")).toBeUndefined();
  });

  test("slug viejo de ONG no activa → not_found", async () => {
    const { client } = fakeClient({ tenant_slug_redirects: { data: { tenant_id: "a-id", tenants: { slug: "ong-nueva", status: "suspended" } }, error: null } });
    await expect(resolveHost("ong-vieja.miong.com.ar", cfg, { cache, client })).resolves.toEqual({ kind: "not_found" });
  });

  test("un error de la base lanza y no se guarda en caché", async () => {
    const bad = fakeClient({ tenants: { data: null, error: { message: "boom" } } });
    await expect(resolveHost("ong-a.miong.com.ar", cfg, { cache, client: bad.client })).rejects.toThrow(/boom/);
    const good = fakeClient({ tenants: { data: ong, error: null } });
    await expect(resolveHost("ong-a.miong.com.ar", cfg, { cache, client: good.client })).resolves.toMatchObject({ kind: "tenant" });
    expect(good.from).toHaveBeenCalledTimes(1);
  });

  test("error en la consulta de redirecciones también lanza", async () => {
    const { client } = fakeClient({ tenant_slug_redirects: { data: null, error: { message: "caído" } } });
    await expect(resolveHost("ong-vieja.miong.com.ar", cfg, { cache, client })).rejects.toThrow(/caído/);
  });
});
