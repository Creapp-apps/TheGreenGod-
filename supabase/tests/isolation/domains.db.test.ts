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
  await db.query("delete from public.tenant_domains where tenant_id = any($1::uuid[])", [[A, B]]);
  provider = new FakeDomainProvider();
  dns = new FakeDnsVerifier();
  deps = { provider, dns, db: admin };
});

afterAll(async () => {
  await db?.query("delete from public.tenant_domains where tenant_id = any($1::uuid[])", [[A, B]]);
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
    expect(await addCustomDomain(B, "ong.org", deps)).toEqual({ ok: false, error: "ya_existe" });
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

  test("remove borra la fila y el dominio del proveedor", async () => {
    const id = await addVerified(A, "uno.org");
    expect(await removeDomain(A, id, deps)).toEqual({ ok: true });
    expect(await rowOf(id)).toBeUndefined();
    expect(provider.domains.has("uno.org")).toBe(false);
  });
});

