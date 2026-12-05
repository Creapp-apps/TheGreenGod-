import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { hostCache } from "@/lib/tenant/host-cache";
import { hashToken } from "@/lib/identity/tokens";
import { FakeDnsVerifier } from "./dns";
import { memDb } from "./testing/mem-db";
import { FakeDomainProvider } from "./fake";
import { addCustomDomain, checkDomain, defaultDomainDeps, listDomains, removeDomain, resetCheckThrottle, setPrimaryDomain, VERIFY_TXT_NAME, type DomainDeps } from "./service";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let mem: ReturnType<typeof memDb>;
let provider: FakeDomainProvider;
let dns: FakeDnsVerifier;
let deps: DomainDeps;
const env0 = { ...process.env };
const tokenOf = (recs: { type: string; value: string }[]) => recs.find((r) => r.type === "TXT")!.value.replace("miong-verify=", "");

beforeEach(() => {
  process.env.MIONG_ROOT_DOMAIN = "miong.com.ar";
  process.env.PLATFORM_HOST = "app.miong.com.ar";
  mem = memDb();
  provider = new FakeDomainProvider();
  dns = new FakeDnsVerifier();
  deps = { provider, dns, db: mem.db, now: () => new Date("2026-12-04T12:00:00Z") };
  hostCache.clear();
  resetCheckThrottle();
});
afterEach(() => {
  process.env = { ...env0 };
});

/** Alta + TXT propio cargado. */
async function addWithTxt(tenant: string, host: string) {
  const r = await addCustomDomain(tenant, host, deps);
  if (!r.ok) throw new Error("alta falló");
  dns.set(VERIFY_TXT_NAME(host), [`miong-verify=${tokenOf(r.records)}`]);
  return r;
}

describe("addCustomDomain", () => {
  test("alta: pending, registros del proveedor + TXT propio; el token queda solo como hash", async () => {
    const r = await addCustomDomain(A, "Ong.Org", deps);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const txt = r.records.find((x) => x.type === "TXT")!;
    expect(txt.name).toBe("_miong-verify.ong.org");
    const token = tokenOf(r.records);
    expect(token.length).toBeGreaterThanOrEqual(43); // 256 bits en base64url
    const row = mem.rows[0];
    expect(row).toMatchObject({ tenant_id: A, hostname: "ong.org", kind: "custom", status: "pending" });
    expect(row.verify_token_hash).toBe(hashToken(token));
    expect(JSON.stringify(row)).not.toContain(token); // ni en dns_records ni en ninguna columna
    expect(provider.calls.map((c) => c.op)).toEqual(["add"]);
  });

  test("hostname inválido → invalido, sin tocar proveedor ni base", async () => {
    for (const raw of ["x.miong.com.ar", "1.2.3.4", "ong.org:80", "*.ong.org"]) {
      expect(await addCustomDomain(A, raw, deps)).toEqual({ ok: false, error: "invalido" });
    }
    expect(provider.calls).toEqual([]);
    expect(mem.rows).toEqual([]);
  });

  test("verificado de otra ONG → ya_existe genérico, sin llamar al proveedor ni tocar nada", async () => {
    const id = await addWithTxt(B, "ong.org");
    provider.setVerified("ong.org", true);
    provider.setMisconfigured("ong.org", false);
    await checkDomain(B, id.domainId, deps);
    provider.calls.length = 0;
    const before = JSON.stringify(mem.rows);
    expect(await addCustomDomain(A, "ONG.org", deps)).toEqual({ ok: false, error: "ya_existe" });
    expect(provider.calls).toEqual([]);
    expect(JSON.stringify(mem.rows)).toBe(before);
    expect(mem.rows[0].tenant_id).toBe(B);
  });

  test("misconfigured de otra ONG → ya_existe (ya demostró ser suyo)", async () => {
    const id = await addWithTxt(B, "ong.org");
    provider.setVerified("ong.org", true); // queda misconfigured
    await checkDomain(B, id.domainId, deps);
    expect(mem.rows[0].status).toBe("misconfigured");
    expect(await addCustomDomain(A, "ong.org", deps)).toEqual({ ok: false, error: "ya_existe" });
  });

  test("pending de otra ONG → la ONG que agrega lo reclama: mismo resultado que un alta normal, token nuevo, la otra lo pierde", async () => {
    const a = await addWithTxt(A, "ong.org"); // A tiene el TXT cargado con su token
    const tokenA = tokenOf(a.records);
    hostCache.set("ong.org", { kind: "not_found" });
    hostCache.set("x.org", { kind: "tenant", tenant: { id: A, slug: "a", name: "A", host: "x.org" } });
    const r = await addCustomDomain(B, "ong.org", deps);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // misma forma que un alta nueva: registros del proveedor + TXT propio
    expect(r.records.some((x) => x.type === "CNAME")).toBe(true);
    expect(tokenOf(r.records)).not.toBe(tokenA);
    expect(mem.rows).toHaveLength(1);
    expect(mem.rows[0]).toMatchObject({ tenant_id: B, status: "pending", verified_at: null, is_primary: false });
    expect(mem.rows[0].verify_token_hash).toBe(hashToken(tokenOf(r.records)));
    expect(JSON.stringify(mem.rows[0])).not.toContain(tokenOf(r.records));
    // A ya no lo ve y no puede verificarlo, aunque su TXT siga cargado
    expect((await listDomains(A, { db: mem.db })).map((d) => d.hostname)).toEqual([]);
    expect(await checkDomain(A, a.domainId, deps)).toEqual({ error: "no_encontrado" });
    expect(await removeDomain(A, a.domainId, deps)).toEqual({ ok: false, error: "no_encontrado" });
    // el proveedor quedó consistente: sigue una sola copia (se soltó y se volvió a agregar)
    expect(provider.domains.has("ong.org")).toBe(true);
    expect(provider.calls.map((c) => c.op)).toEqual(["add", "remove", "add"]);
    // cachés de ambas ONG
    expect(hostCache.get("ong.org")).toBeUndefined();
    expect(hostCache.get("x.org")).toBeUndefined();
    // y el token viejo de A no sirve para B: con el TXT de A, B sigue pending
    expect(await checkDomain(B, r.domainId, deps)).toEqual({ status: "pending" });
  });

  test("dos reclamos a la vez sobre el mismo pending → gana uno, el otro ya_existe, una sola fila", async () => {
    const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    await addCustomDomain(A, "ong.org", deps);
    const [rb, rc] = await Promise.all([addCustomDomain(B, "ong.org", deps), addCustomDomain(C, "ong.org", deps)]);
    // No se asume que ambas lecturas ocurran antes de cualquier update: a lo sumo un ya_existe y un único dueño final.
    const failed = [rb, rc].filter((x) => !x.ok);
    expect(failed.length).toBeLessThanOrEqual(1);
    for (const f of failed) expect(f).toEqual({ ok: false, error: "ya_existe" });
    expect([rb, rc].some((x) => x.ok)).toBe(true);
    expect(mem.rows).toHaveLength(1);
    expect([B, C]).toContain(mem.rows[0].tenant_id);
    if (!rb.ok) expect(mem.rows[0].tenant_id).toBe(C);
    if (!rc.ok) expect(mem.rows[0].tenant_id).toBe(B);
  });

  test("reclamo: si el proveedor falla, no queda la fila (proveedor) y la otra ONG no la recupera", async () => {
    await addCustomDomain(A, "ong.org", deps);
    provider.failNext = "add";
    // el fake falla en el primer add que ve; el remove previo no cuenta
    provider.failNext = "add";
    expect(await addCustomDomain(B, "ong.org", deps)).toEqual({ ok: false, error: "proveedor" });
    expect(mem.rows).toEqual([]);
  });

  test("pending vence a los 14 días: no se lista y se borra (también del proveedor)", async () => {
    await addCustomDomain(A, "ong.org", deps);
    await addCustomDomain(A, "otra.org", deps);
    mem.rows[0].updated_at = new Date("2026-11-01T00:00:00Z").toISOString(); // 33 días antes de "ahora"
    const l = await listDomains(A, { db: mem.db, provider, now: () => new Date("2026-12-04T12:00:00Z") });
    expect(l.map((d) => d.hostname)).toEqual(["otra.org"]);
    expect(mem.rows.map((r) => r.hostname)).toEqual(["otra.org"]);
    expect(provider.domains.has("ong.org")).toBe(false);
    // un verificado viejo NO vence
    const v = await addWithTxt(A, "viejo.org");
    provider.setVerified("viejo.org", true);
    provider.setMisconfigured("viejo.org", false);
    await checkDomain(A, v.domainId, deps);
    mem.rows.find((r) => r.hostname === "viejo.org")!.updated_at = new Date("2025-01-01T00:00:00Z").toISOString();
    expect((await listDomains(A, { db: mem.db, now: () => new Date("2026-12-04T12:00:00Z") })).map((d) => d.hostname).sort()).toEqual(["otra.org", "viejo.org"]);
  });

  test("Verificar sobre un pending no estira su vencimiento", async () => {
    const r = await addCustomDomain(A, "ong.org", deps);
    if (!r.ok) throw new Error();
    const t0 = mem.rows[0].updated_at;
    await checkDomain(A, r.domainId, deps);
    expect(mem.rows[0].updated_at).toBe(t0);
  });

  test("pending vencido que otra ONG reclama: se limpia y el reclamo anda", async () => {
    await addCustomDomain(A, "ong.org", deps);
    mem.rows[0].updated_at = new Date("2026-11-01T00:00:00Z").toISOString();
    expect((await addCustomDomain(B, "ong.org", deps)).ok).toBe(true);
    expect(mem.rows).toHaveLength(1);
    expect(mem.rows[0].tenant_id).toBe(B);
  });

  test("falla del proveedor → proveedor y no queda la fila", async () => {
    provider.failNext = "add";
    expect(await addCustomDomain(A, "ong.org", deps)).toEqual({ ok: false, error: "proveedor" });
    expect(mem.rows).toEqual([]);
  });

  test("si falla guardar los registros DNS → proveedor, se suelta en el proveedor y se borra la fila", async () => {
    mem.ctl.failWhen = (op, payload) => op === "update" && !!payload && "dns_records" in payload;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await addCustomDomain(A, "ong.org", deps)).toEqual({ ok: false, error: "proveedor" });
    expect(mem.rows).toEqual([]);
    expect(provider.domains.has("ong.org")).toBe(false);
    err.mockRestore();
  });

  test("si además falla el borrado del rollback → log genérico, sin lanzar; la fila queda pending (no resuelve)", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    provider.failNext = "add";
    mem.ctl.failWhen = (op) => op === "delete";
    expect(await addCustomDomain(A, "ong.org", deps)).toEqual({ ok: false, error: "proveedor" });
    expect(err).toHaveBeenCalledWith("[dominios] no se pudo deshacer un alta fallida");
    expect(mem.rows[0]).toMatchObject({ status: "pending", verified_at: null, tenant_id: A });
    err.mockRestore();
  });

  test("volver a agregar un pending propio genera token nuevo (el anterior deja de servir)", async () => {
    const r1 = await addWithTxt(A, "ong.org");
    const r2 = await addCustomDomain(A, "ong.org", deps);
    expect(r2.ok && r2.domainId).toBe(r1.domainId);
    expect(provider.calls.filter((c) => c.op === "add")).toHaveLength(1);
    expect(await checkDomain(A, r1.domainId, deps)).toEqual({ status: "pending" }); // el TXT viejo ya no coincide
  });
});

describe("checkDomain", () => {
  test("Vercel lo da por verificado pero sin el TXT propio → sigue pending", async () => {
    const r = await addCustomDomain(A, "ong.org", deps);
    if (!r.ok) throw new Error();
    provider.setVerified("ong.org", true);
    provider.setMisconfigured("ong.org", false);
    expect(await checkDomain(A, r.domainId, deps)).toEqual({ status: "pending" });
    expect(mem.rows[0]).toMatchObject({ status: "pending", verified_at: null });
  });

  test("TXT ajeno o de otro token → pending", async () => {
    const r = await addCustomDomain(A, "ong.org", deps);
    if (!r.ok) throw new Error();
    dns.set("_miong-verify.ong.org", ["miong-verify=otro-token", "v=spf1 -all"]);
    provider.setVerified("ong.org", true);
    provider.setMisconfigured("ong.org", false);
    expect((await checkDomain(A, r.domainId, deps) as { status: string }).status).toBe("pending");
  });

  test("TXT ok + verify ok + config misconfigured → misconfigured y no resuelve en resolveHost", async () => {
    const r = await addWithTxt(A, "ong.org");
    provider.setVerified("ong.org", true); // misconfigured queda en true
    expect(await checkDomain(A, r.domainId, deps)).toEqual({ status: "misconfigured" });
    expect(mem.rows[0]).toMatchObject({ status: "misconfigured" });
    expect(mem.rows[0].verified_at).not.toBeNull(); // regla de 0038
    // resolveHost solo sirve status 'verified' (ver lookup.test.ts): la fila misconfigured no cumple el filtro
    expect(mem.rows.filter((x) => x.status === "verified")).toHaveLength(0);
  });

  test("todo ok → verified; invalida la caché de la ONG", async () => {
    const r = await addWithTxt(A, "ong.org");
    provider.setVerified("ong.org", true);
    provider.setMisconfigured("ong.org", false);
    hostCache.set("ong.org", { kind: "not_found" });
    hostCache.set("otra.org", { kind: "tenant", tenant: { id: A, slug: "a", name: "A", host: "otra.org" } });
    expect(await checkDomain(A, r.domainId, deps)).toEqual({ status: "verified" });
    expect(mem.rows[0]).toMatchObject({ status: "verified", verified_at: "2026-12-04T12:00:00.000Z", last_checked_at: "2026-12-04T12:00:00.000Z" });
    expect(hostCache.get("ong.org")).toBeUndefined();
    expect(hostCache.get("otra.org")).toBeUndefined();
  });

  test("un dominio verificado que pierde la configuración pasa a misconfigured sin volver a pedir el TXT", async () => {
    const r = await addWithTxt(A, "ong.org");
    provider.setVerified("ong.org", true);
    provider.setMisconfigured("ong.org", false);
    await checkDomain(A, r.domainId, deps);
    resetCheckThrottle();
    dns.set("_miong-verify.ong.org", []);
    provider.setMisconfigured("ong.org", true);
    expect(await checkDomain(A, r.domainId, deps)).toEqual({ status: "misconfigured" });
  });

  test("verificar dos veces en un minuto rechaza la segunda; pasado el minuto vuelve a andar; es por dominio", async () => {
    const r = await addWithTxt(A, "ong.org");
    const r2 = await addWithTxt(A, "otra.org");
    expect(await checkDomain(A, r.domainId, deps)).toEqual({ status: "pending" });
    expect(await checkDomain(A, r.domainId, deps)).toEqual({ error: "espera" });
    expect(await checkDomain(A, r2.domainId, deps)).toEqual({ status: "pending" });
    const later = { ...deps, now: () => new Date("2026-12-04T12:01:01Z") };
    expect(await checkDomain(A, r.domainId, later)).toEqual({ status: "pending" });
  });

  test("primera verificación: si el TXT desaparece tras consultar al proveedor, sigue pending (re-chequeo de TXT)", async () => {
    const r = await addWithTxt(A, "ong.org");
    provider.setVerified("ong.org", true);
    provider.setMisconfigured("ong.org", false);
    const orig = provider.verify.bind(provider);
    provider.verify = async (h: string) => {
      dns.set("_miong-verify.ong.org", []); // el TXT se retira a mitad de camino
      return orig(h);
    };
    expect(await checkDomain(A, r.domainId, deps)).toEqual({ status: "pending" });
    expect(mem.rows[0]).toMatchObject({ status: "pending", verified_at: null });
  });

  test("DNS o proveedor caído → error y no cambia nada", async () => {
    const r = await addWithTxt(A, "ong.org");
    provider.failNext = "verify";
    expect(await checkDomain(A, r.domainId, deps)).toEqual({ status: "error" });
    expect(mem.rows[0]).toMatchObject({ status: "pending", verified_at: null });
  });
});

describe("setPrimaryDomain / removeDomain", () => {
  async function verified(tenant: string, host: string) {
    const r = await addWithTxt(tenant, host);
    provider.setVerified(host, true);
    provider.setMisconfigured(host, false);
    await checkDomain(tenant, r.domainId, deps);
    return r.domainId;
  }

  test("primario: solo verificado; invalida la caché", async () => {
    const pend = await addCustomDomain(A, "pend.org", deps);
    if (!pend.ok) throw new Error();
    expect(await setPrimaryDomain(A, pend.domainId, deps)).toEqual({ ok: false, error: "no_verificado" });
    const id = await verified(A, "ong.org");
    hostCache.set("ong.org", { kind: "not_found" });
    expect(await setPrimaryDomain(A, id, deps)).toEqual({ ok: true });
    expect(mem.rows.find((r) => r.id === id)!.is_primary).toBe(true);
    expect(mem.rpcCalls).toEqual([id]);
  });

  test("checkDomain/setPrimary/remove con un domainId de B → no_encontrado, B intacto y sin llamar a la RPC ni al proveedor", async () => {
    const idB = await verified(B, "ong-b.org");
    const before = JSON.stringify(mem.rows);
    provider.calls.length = 0;
    expect(await checkDomain(A, idB, deps)).toEqual({ error: "no_encontrado" });
    expect(await setPrimaryDomain(A, idB, deps)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await removeDomain(A, idB, deps)).toEqual({ ok: false, error: "no_encontrado" });
    expect(mem.rpcCalls).toEqual([]);
    expect(provider.calls).toEqual([]);
    expect(JSON.stringify(mem.rows)).toBe(before);
    expect(provider.domains.has("ong-b.org")).toBe(true);
  });

  test("remove: quita del proveedor y de la base; el primario con otros verificados pide elegir otro antes", async () => {
    const id1 = await verified(A, "uno.org");
    const id2 = await verified(A, "dos.org");
    await setPrimaryDomain(A, id1, deps);
    expect(await removeDomain(A, id1, deps)).toEqual({ ok: false, error: "es_primario" });
    expect(await removeDomain(A, id2, deps)).toEqual({ ok: true });
    expect(provider.domains.has("dos.org")).toBe(false);
    expect(await removeDomain(A, id1, deps)).toEqual({ ok: true }); // ya es el último
    expect(mem.rows).toEqual([]);
  });

  test("remove: si el proveedor falla, la fila queda", async () => {
    const id = await verified(A, "uno.org");
    provider.failNext = "remove";
    expect(await removeDomain(A, id, deps)).toEqual({ ok: false, error: "proveedor" });
    expect(mem.rows).toHaveLength(1);
  });
});

describe("listDomains / defaultDomainDeps", () => {
  test("lista solo los de la ONG y nunca expone el hash del token", async () => {
    await addCustomDomain(A, "ong.org", deps);
    await addCustomDomain(B, "ong-b.org", deps);
    const l = await listDomains(A, { db: mem.db });
    expect(l.map((d) => d.hostname)).toEqual(["ong.org"]);
    expect(JSON.stringify(l)).not.toContain(String(mem.rows[0].verify_token_hash));
    expect(l[0].txtName).toBe("_miong-verify.ong.org");
  });

  test("producción sin VERCEL_API_TOKEN o VERCEL_PROJECT_ID lanza; dev/test usa el fake", () => {
    expect(() => defaultDomainDeps({ NODE_ENV: "production" })).toThrow(/VERCEL_API_TOKEN/);
    expect(() => defaultDomainDeps({ NODE_ENV: "production", VERCEL_API_TOKEN: "t" })).toThrow(/VERCEL_PROJECT_ID/);
    expect(() => defaultDomainDeps({ NODE_ENV: "production", VERCEL_API_TOKEN: "t", VERCEL_PROJECT_ID: "p" })).not.toThrow();
    // Preview de Vercel corre con NODE_ENV=production y sin las variables: lanza, no cae al fake
    expect(() => defaultDomainDeps({ NODE_ENV: "production", VERCEL_ENV: "preview" })).toThrow(/VERCEL_API_TOKEN/);
    expect(() => defaultDomainDeps({ NODE_ENV: "production", VERCEL_API_TOKEN: "", VERCEL_PROJECT_ID: "p" })).toThrow(/VERCEL_API_TOKEN/);
    expect(defaultDomainDeps({ NODE_ENV: "test" }).provider).toBeInstanceOf(FakeDomainProvider);
    expect(defaultDomainDeps({ NODE_ENV: "development" }).provider).toBeInstanceOf(FakeDomainProvider);
    expect(() => defaultDomainDeps({})).toThrow(/VERCEL_API_TOKEN/); // sin NODE_ENV = producción
  });
});
