import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";

vi.mock("server-only", () => ({}));

import { hostCache } from "@/lib/tenant/host-cache";
import { hashToken } from "@/lib/identity/tokens";
import { FakeDnsVerifier } from "./dns";
import { FakeDomainProvider } from "./fake";
import { addCustomDomain, checkDomain, defaultDomainDeps, listDomains, removeDomain, setPrimaryDomain, VERIFY_TXT_NAME, type DomainDeps } from "./service";

// Base en memoria con la forma del cliente de Supabase que usa el servicio (select/insert/update/delete/rpc + filtros).
type R = Record<string, unknown>;
function memDb() {
  const rows: R[] = [];
  const rpcCalls: string[] = [];
  let n = 0;
  const builder = (op: string, payload?: R, opts?: { head?: boolean }) => {
    const filters: ((r: R) => boolean)[] = [];
    let inserted: R | null = null;
    const matching = () => rows.filter((r) => filters.every((f) => f(r)));
    const run = (): { data: unknown; error: { code?: string } | null; count?: number } => {
      if (op === "insert") {
        if (rows.some((r) => r.hostname === payload!.hostname)) return { data: null, error: { code: "23505" } };
        inserted = { id: `d${++n}`, is_primary: false, verified_at: null, last_checked_at: null, dns_records: [], ...payload };
        rows.push(inserted);
        return { data: inserted, error: null };
      }
      const m = matching();
      if (op === "update") {
        m.forEach((r) => Object.assign(r, payload));
        return { data: null, error: null };
      }
      if (op === "delete") {
        m.forEach((r) => rows.splice(rows.indexOf(r), 1));
        return { data: null, error: null };
      }
      return { data: opts?.head ? null : m, error: null, count: m.length };
    };
    const b: Record<string, unknown> = {
      select: () => b,
      order: () => b,
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
      neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), b),
      maybeSingle: async () => {
        const r = run();
        return { ...r, data: (r.data as R[])[0] ?? null };
      },
      single: async () => run(),
      then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    };
    return b;
  };
  const client = {
    from: () => ({
      select: (_c: string, o?: { head?: boolean }) => builder("select", undefined, o),
      insert: (p: R) => builder("insert", p),
      update: (p: R) => builder("update", p),
      delete: () => builder("delete"),
    }),
    // imita la función SQL real: NO valida la ONG
    rpc: async (_fn: string, a: { p_domain_id: string }) => {
      rpcCalls.push(a.p_domain_id);
      const t = rows.find((r) => r.id === a.p_domain_id);
      if (!t) return { error: { code: "P0002" } };
      rows.filter((r) => r.tenant_id === t.tenant_id).forEach((r) => (r.is_primary = r.id === a.p_domain_id));
      return { error: null };
    },
  };
  return { db: client as unknown as SupabaseClient<Database>, rows, rpcCalls };
}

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

  test("hostname ya cargado por otra ONG → ya_existe, sin llamar al proveedor ni revelar quién", async () => {
    await addCustomDomain(B, "ong.org", deps);
    provider.calls.length = 0;
    const r = await addCustomDomain(A, "ONG.org", deps);
    expect(r).toEqual({ ok: false, error: "ya_existe" });
    expect(provider.calls).toEqual([]);
    expect(mem.rows).toHaveLength(1);
    expect(mem.rows[0].tenant_id).toBe(B);
  });

  test("falla del proveedor → proveedor y no queda la fila", async () => {
    provider.failNext = "add";
    expect(await addCustomDomain(A, "ong.org", deps)).toEqual({ ok: false, error: "proveedor" });
    expect(mem.rows).toEqual([]);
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
    dns.set("_miong-verify.ong.org", []);
    provider.setMisconfigured("ong.org", true);
    expect(await checkDomain(A, r.domainId, deps)).toEqual({ status: "misconfigured" });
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
    expect(defaultDomainDeps({ NODE_ENV: "test" }).provider).toBeInstanceOf(FakeDomainProvider);
    expect(defaultDomainDeps({ NODE_ENV: "development" }).provider).toBeInstanceOf(FakeDomainProvider);
    expect(() => defaultDomainDeps({})).toThrow(/VERCEL_API_TOKEN/); // sin NODE_ENV = producción
  });
});
