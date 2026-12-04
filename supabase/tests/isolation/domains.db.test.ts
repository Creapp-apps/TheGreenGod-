import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createHostCache } from "@/lib/tenant/host-cache";
import type { HostConfig } from "@/lib/tenant/host";
import { resolveHost } from "@/lib/tenant/lookup";
import { FakeDnsVerifier } from "@/lib/domains/dns";
import { FakeDomainProvider } from "@/lib/domains/fake";
import { addCustomDomain, checkDomain, removeDomain, setPrimaryDomain, VERIFY_TXT_NAME, type DomainDeps } from "@/lib/domains/service";
import type { Database } from "@/types/database.types";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS } from "./fixtures";
import { localEnv } from "./rest";

vi.mock("server-only", () => ({}));

// Task 21 de la Fase 3: servicio de dominios contra la base real (checks de 0038, set_primary_domain, resolveHost).
// El proveedor y el DNS son falsos: no hay red hacia Vercel ni consultas DNS.

const T = 240_000;
const A = TENANTS.A.id;
const B = TENANTS.B.id;
const C = TENANTS.C.id;
const cfg: HostConfig = { rootDomain: "miong.com.ar", platformHost: "app.miong.com.ar", devTenantSlug: null, production: true };
let db: Client;
let admin: SupabaseClient<Database>;
let provider: FakeDomainProvider;
let dns: FakeDnsVerifier;
let deps: DomainDeps;
const saved = { r: process.env.MIONG_ROOT_DOMAIN, p: process.env.PLATFORM_HOST };

const tokenOf = (recs: { type: string; value: string }[]) => recs.find((r) => r.type === "TXT")!.value.replace("miong-verify=", "");
const rowOf = async (id: string) => (await db.query("select * from public.tenant_domains where id = $1", [id])).rows[0];

async function addVerified(tenant: string, host: string): Promise<string> {
  const r = await addCustomDomain(tenant, host, deps);
  if (!r.ok) throw new Error(`alta ${host}: ${r.error}`);
  dns.set(VERIFY_TXT_NAME(host), [`miong-verify=${tokenOf(r.records)}`]);
  provider.setVerified(host, true);
  provider.setMisconfigured(host, false);
  expect(await checkDomain(tenant, r.domainId, deps)).toEqual({ status: "verified" });
  return r.domainId;
}

beforeAll(async () => {
  await seedTenants();
  db = await getDb();
  const env = localEnv();
  admin = createClient<Database>(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  process.env.MIONG_ROOT_DOMAIN = "miong.com.ar";
  process.env.PLATFORM_HOST = "app.miong.com.ar";
}, T);

beforeEach(async () => {
  await db.query("delete from public.tenant_domains where tenant_id = any($1::uuid[])", [[A, B, C]]);
  provider = new FakeDomainProvider();
  dns = new FakeDnsVerifier();
  deps = { provider, dns, db: admin };
});

afterAll(async () => {
  await db?.query("delete from public.tenant_domains where tenant_id = any($1::uuid[])", [[A, B, C]]);
  await db?.end();
  if (saved.r === undefined) delete process.env.MIONG_ROOT_DOMAIN;
  else process.env.MIONG_ROOT_DOMAIN = saved.r;
  if (saved.p === undefined) delete process.env.PLATFORM_HOST;
  else process.env.PLATFORM_HOST = saved.p;
  await cleanupTenants();
}, T);

describe("dominios propios contra la base", () => {
  test("alta: el token se guarda solo como hash y el hostname es único global", async () => {
    const r = await addCustomDomain(A, "Ong.Org", deps);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const row = await rowOf(r.domainId);
    expect(row).toMatchObject({ tenant_id: A, hostname: "ong.org", status: "pending", verified_at: null, is_primary: false });
    expect(JSON.stringify(row)).not.toContain(tokenOf(r.records));
    expect(row.verify_token_hash).toMatch(/^[0-9a-f]{64}$/);
    // misma ONG, dominio con otras mayúsculas: es el mismo hostname (rota el token, no duplica)
    const again = await addCustomDomain(A, "ONG.org", deps);
    expect(again.ok && again.domainId).toBe(r.domainId);
    expect((await db.query("select 1 from public.tenant_domains where hostname = 'ong.org'")).rowCount).toBe(1);
    expect(provider.calls.filter((c) => c.op === "add")).toHaveLength(1);
  });

  test("dominio que Vercel da por verificado pero sin el TXT propio → sigue pending y no resuelve", async () => {
    const r = await addCustomDomain(A, "ong.org", deps);
    if (!r.ok) throw new Error();
    provider.setVerified("ong.org", true);
    provider.setMisconfigured("ong.org", false);
    expect(await checkDomain(A, r.domainId, deps)).toEqual({ status: "pending" });
    expect((await rowOf(r.domainId)).verified_at).toBeNull();
    const cache = createHostCache({ ttlMs: 1000, negativeTtlMs: 1000, maxEntries: 10 });
    expect(await resolveHost("ong.org", cfg, { cache, client: admin })).toEqual({ kind: "not_found" });
  });

  test("TXT ok + verify ok + config misconfigured → misconfigured, no resuelve en resolveHost", async () => {
    const r = await addCustomDomain(A, "ong.org", deps);
    if (!r.ok) throw new Error();
    dns.set("_miong-verify.ong.org", [`miong-verify=${tokenOf(r.records)}`]);
    provider.setVerified("ong.org", true); // config sigue mal
    expect(await checkDomain(A, r.domainId, deps)).toEqual({ status: "misconfigured" });
    const row = await rowOf(r.domainId);
    expect(row.status).toBe("misconfigured");
    expect(row.verified_at).not.toBeNull();
    const cache = createHostCache({ ttlMs: 1000, negativeTtlMs: 1000, maxEntries: 10 });
    expect(await resolveHost("ong.org", cfg, { cache, client: admin })).toEqual({ kind: "not_found" });
  });

  test("todo ok → verified; resolveHost lo resuelve; un solo primario", async () => {
    const id1 = await addVerified(A, "uno.org");
    const id2 = await addVerified(A, "dos.org");
    const cache = createHostCache({ ttlMs: 1000, negativeTtlMs: 1000, maxEntries: 10 });
    expect(await resolveHost("uno.org", cfg, { cache, client: admin })).toMatchObject({ kind: "tenant", tenant: { id: A } });
    expect(await setPrimaryDomain(A, id1, deps)).toEqual({ ok: true });
    expect(await setPrimaryDomain(A, id2, deps)).toEqual({ ok: true });
    const prim = (await db.query("select hostname from public.tenant_domains where tenant_id = $1 and is_primary", [A])).rows;
    expect(prim).toEqual([{ hostname: "dos.org" }]);
  });

  test("checkDomain/setPrimary/remove con un domainId de B → no_encontrado y B intacto (RPC no se llama)", async () => {
    const idB = await addVerified(B, "ong-b.org");
    await setPrimaryDomain(B, idB, deps);
    const before = await rowOf(idB);
    provider.calls.length = 0;
    expect(await checkDomain(A, idB, deps)).toEqual({ error: "no_encontrado" });
    expect(await setPrimaryDomain(A, idB, deps)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await removeDomain(A, idB, deps)).toEqual({ ok: false, error: "no_encontrado" });
    expect(provider.calls).toEqual([]);
    expect(await rowOf(idB)).toEqual(before);
    expect(provider.domains.has("ong-b.org")).toBe(true);
  });

  test("pending de A → B lo reclama (dueña, token nuevo); A ya no lo ve ni puede verificarlo", async () => {
    const a = await addCustomDomain(A, "ong.org", deps);
    if (!a.ok) throw new Error();
    dns.set("_miong-verify.ong.org", [`miong-verify=${tokenOf(a.records)}`]);
    const b = await addCustomDomain(B, "ong.org", deps);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    const rows = (await db.query("select tenant_id, status, verify_token_hash, verified_at from public.tenant_domains where hostname = 'ong.org'")).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenant_id: B, status: "pending", verified_at: null });
    expect(tokenOf(b.records)).not.toBe(tokenOf(a.records));
    expect(await checkDomain(A, a.domainId, deps)).toEqual({ error: "no_encontrado" });
    expect(await checkDomain(B, b.domainId, deps)).toEqual({ status: "pending" }); // el TXT de A no sirve a B
  });

  test("A verificado → B recibe ya_existe y nada cambia", async () => {
    await addVerified(A, "ong.org");
    const before = (await db.query("select * from public.tenant_domains where hostname = 'ong.org'")).rows;
    expect(await addCustomDomain(B, "ong.org", deps)).toEqual({ ok: false, error: "ya_existe" });
    expect((await db.query("select * from public.tenant_domains where hostname = 'ong.org'")).rows).toEqual(before);
  });

  test("dos reclamos simultáneos (B y C) de un pending de A → gana uno, una sola fila", async () => {
    await addCustomDomain(A, "ong.org", deps);
    const [rb, rc] = await Promise.all([addCustomDomain(B, "ong.org", deps), addCustomDomain(C, "ong.org", deps)]);
    // No se asume el entrelazado: si las dos lecturas ocurren antes de cualquier update, las dos pueden salir ok (la última
    // escritura queda dueña). Lo que no puede pasar: más de un ya_existe, otro error, filas repetidas o un dueño ajeno.
    const results = [rb, rc];
    expect(results.filter((x) => !x.ok)).toSatisfy((l: { ok: false; error: string }[]) => l.length <= 1 && l.every((x) => x.error === "ya_existe"));
    expect(results.some((x) => x.ok)).toBe(true);
    const rows = (await db.query("select tenant_id from public.tenant_domains where hostname = 'ong.org'")).rows;
    expect(rows).toHaveLength(1);
    expect([B, C]).toContain(rows[0].tenant_id);
    // el que recibió ya_existe no es el dueño final
    if (!rb.ok) expect(rows[0].tenant_id).toBe(C);
    if (!rc.ok) expect(rows[0].tenant_id).toBe(B);
  });

  test("remove borra la fila y el dominio del proveedor", async () => {
    const id = await addVerified(A, "uno.org");
    expect(await removeDomain(A, id, deps)).toEqual({ ok: true });
    expect(await rowOf(id)).toBeUndefined();
    expect(provider.domains.has("uno.org")).toBe(false);
  });
});

