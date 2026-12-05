import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { createHostCache } from "@/lib/tenant/host-cache";
import type { HostConfig } from "@/lib/tenant/host";
import { resolveHost } from "@/lib/tenant/lookup";
import type { Database } from "@/types/database.types";
import { getDb } from "./db";
import { asUser, cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { localEnv, serviceRest } from "./rest";

vi.mock("server-only", () => ({})); // lookup.ts e inactive-brand.ts son server-only; acá corren en Node

// Task 7 de la Fase 6: ONG suspendida o cancelada → `inactive` (503 con su marca); provisioning y desconocida → 404 uniforme.
const T = 240_000;
const cfg: HostConfig = { rootDomain: "miong.com.ar", platformHost: "app.miong.com.ar", devTenantSlug: null, production: true };
let db: Client;
let seeded: Seeded;
const tmp: string[] = [];

const client = () => {
  const env = localEnv();
  return createClient<Database>(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
};
const resolve = (host: string, cache = createHostCache({ ttlMs: 30_000, negativeTtlMs: 5_000, maxEntries: 10 })) =>
  resolveHost(host, cfg, { cache, client: client() });

async function tmpTenant(status: string): Promise<{ id: string; slug: string }> {
  const id = randomUUID();
  const slug = `ss-${id.slice(0, 8)}`;
  await db.query("insert into public.tenants (id, slug, name, status) values ($1, $2, 'ONG temporal', $3)", [id, slug, status]);
  tmp.push(id);
  return { id, slug };
}

beforeAll(async () => {
  seeded = await seedTenants();
  db = await getDb();
}, T);

afterAll(async () => {
  if (tmp.length) {
    await db.query("delete from public.tenant_branding where tenant_id = any($1::uuid[])", [tmp]).catch(() => {});
    await db.query("delete from public.tenants where id = any($1::uuid[])", [tmp]).catch(() => {});
  }
  await db?.end();
  await cleanupTenants();
}, T);

describe("host de una ONG suspendida o cancelada (base real)", () => {
  test("suspendida → inactive con su id y nombre; cancelada → igual; A/B/A/B no se cruzan", async () => {
    const cancelled = await tmpTenant("cancelled");
    for (const [host, id] of [
      ["ong-c.miong.com.ar", TENANTS.C.id],
      [`${cancelled.slug}.miong.com.ar`, cancelled.id],
      ["ong-c.miong.com.ar", TENANTS.C.id],
      [`${cancelled.slug}.miong.com.ar`, cancelled.id],
    ] as const) {
      const r = await resolve(host);
      expect(r.kind).toBe("inactive");
      expect(r.kind === "inactive" && r.tenant.id).toBe(id);
    }
    // una activa sigue siendo tenant
    await expect(resolve("ong-a.miong.com.ar")).resolves.toMatchObject({ kind: "tenant", tenant: { id: TENANTS.A.id } });
  });

  test("provisioning y slug inexistente → el mismo not_found (forma idéntica)", async () => {
    const prov = await tmpTenant("provisioning");
    const a = await resolve(`${prov.slug}.miong.com.ar`);
    const b = await resolve("nadie-existe-ss.miong.com.ar");
    expect(a).toEqual({ kind: "not_found" });
    expect(b).toEqual(a);
  });

  test("reactivar restablece el servicio sin esperar el TTL: invalidateTenantCaches vacía el host y los not_found", async () => {
    const { invalidateTenantCaches } = await import("@/lib/platform/invalidate");
    const { hostCache } = await import("@/lib/tenant/host-cache");
    const t = await tmpTenant("suspended");
    const host = `${t.slug}.miong.com.ar`;
    const c = createHostCache({ ttlMs: 30_000, negativeTtlMs: 5_000, maxEntries: 10 });
    expect(await resolveHost(host, cfg, { cache: c, client: client() })).toMatchObject({ kind: "inactive" });
    await db.query("select public.set_tenant_status($1, 'active', 'reactivación de prueba', 90)", [t.id]);
    // con la caché sin invalidar, sigue el estado viejo (por el TTL)
    expect(await resolveHost(host, cfg, { cache: c, client: client() })).toMatchObject({ kind: "inactive" });
    // la instancia del proceso: se llena, se invalida con la misma función que usa changeTenantStatus y se re-resuelve
    hostCache.set(host, { kind: "inactive", tenant: { id: t.id, slug: t.slug, name: "ONG temporal", host } });
    hostCache.set("fantasma-ss.miong.com.ar", { kind: "not_found" });
    invalidateTenantCaches(t.id);
    expect(hostCache.get(host)).toBeUndefined();
    expect(hostCache.get("fantasma-ss.miong.com.ar")).toBeUndefined();
    expect(await resolve(host)).toMatchObject({ kind: "tenant", tenant: { id: t.id } });
  });
});

describe("marca de la ONG inactiva (getInactiveTenantBrand)", () => {
  test("devuelve la marca de ESA ONG suspendida; null para una activa", async () => {
    const env = localEnv();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", env.API_URL);
    vi.stubEnv("SUPABASE_URL", env.API_URL);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", env.SERVICE_ROLE_KEY);
    const { getInactiveTenantBrand } = await import("@/lib/platform/inactive-brand");
    const t = await tmpTenant("suspended");
    await db.query("insert into public.tenant_branding (tenant_id, display_name, color_primary) values ($1, 'Marca Propia', '#123456')", [t.id]);
    const b = await getInactiveTenantBrand(t.id);
    expect(b?.displayName).toBe("Marca Propia");
    expect(b?.palette.primary).toBe("#123456");
    expect(b?.tenantId).toBe(t.id);
    expect(await getInactiveTenantBrand(TENANTS.A.id)).toBeNull();
    vi.unstubAllEnvs();
  });
});

describe("sesión de usuario de una ONG suspendida (RLS por PostgREST)", () => {
  test("el Presidente de C (suspendida), con su JWT vigente, no lee NADA de las tablas de la ONG; B y A siguen leyendo lo suyo", async () => {
    const tables = Object.keys(seeded.rowIds.C).filter((t) => t !== "tenants");
    expect(tables.length).toBeGreaterThan(5);
    const svc = serviceRest();
    let withData = 0;
    for (const table of tables) {
      // control: la ONG C sí tiene filas (service_role); la sesión suspendida no ve ninguna
      const real = await svc.select(table, `select=*&tenant_id=eq.${TENANTS.C.id}`);
      if (real.rows.length > 0) withData++;
      for (const role of ["presidente", "paciente"] as const) {
        const r = await asUser(seeded, "C", role).select(table, "select=*");
        expect(r.rows, `${table} (${role})`).toEqual([]);
      }
    }
    expect(withData).toBeGreaterThan(5);
    // la activa no se ve afectada
    expect((await asUser(seeded, "A", "presidente").select("members", "select=id")).rows.length).toBeGreaterThan(0);
    // y no puede escribir: el insert en una tabla de negocio es rechazado
    const w = await asUser(seeded, "C", "presidente").insertMinimal("members", { tenant_id: TENANTS.C.id, full_name: "x" });
    expect(w.status).toBeGreaterThanOrEqual(400);
  }, T);
});
