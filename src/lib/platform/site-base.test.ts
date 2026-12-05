import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ client: {} as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => hoisted.client }));

import { LEGACY_INTEGRATION_TENANT_ID } from "@/lib/tenant/constants";
import { getTenantSiteBase, resetTenantSiteBaseCache } from "./tenants";

type Call = { table: string; op: string; args: unknown[] };
type Res = { data: unknown; error?: { message: string } | null };

/** Cliente falso que registra cada filtro (.eq, .not) para poder afirmarlos. */
function fake(tables: Record<string, Res>) {
  const calls: Call[] = [];
  const chain = (t: string): unknown =>
    new Proxy({}, {
      get: (_o, k: string) =>
        k === "maybeSingle"
          ? async () => ({ data: tables[t].data, error: tables[t].error ?? null })
          : (...args: unknown[]) => {
              calls.push({ table: t, op: k, args });
              return chain(t);
            },
    });
  return { client: { from: (t: string) => chain(t) } as never, calls };
}
const has = (calls: Call[], table: string, op: string, ...args: unknown[]) =>
  calls.some((c) => c.table === table && c.op === op && JSON.stringify(c.args) === JSON.stringify(args));

const B = "00000000-0000-4000-8000-0000000000bb";

beforeEach(() => {
  resetTenantSiteBaseCache();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("MIONG_ROOT_DOMAIN", "miong.test");
  vi.stubEnv("PLATFORM_HOST", "app.miong.test");
  vi.stubEnv("SITE_URL", "https://tgg.example");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("getTenantSiteBase", () => {
  test("dominio propio: filtra por ONG, principal, verificado y verified_at no nulo", async () => {
    const f = fake({ tenant_domains: { data: { hostname: "club-b.com.ar" } }, tenants: { data: null } });
    expect(await getTenantSiteBase(B, f.client)).toBe("https://club-b.com.ar");
    expect(has(f.calls, "tenant_domains", "eq", "tenant_id", B)).toBe(true);
    expect(has(f.calls, "tenant_domains", "eq", "is_primary", true)).toBe(true);
    expect(has(f.calls, "tenant_domains", "eq", "status", "verified")).toBe(true);
    expect(has(f.calls, "tenant_domains", "not", "verified_at", "is", null)).toBe(true);
  });
  test("sin dominio propio: subdominio, con la ONG activa", async () => {
    const f = fake({ tenant_domains: { data: null }, tenants: { data: { slug: "ong-b" } } });
    expect(await getTenantSiteBase(B, f.client)).toBe("https://ong-b.miong.test");
    expect(has(f.calls, "tenants", "eq", "id", B)).toBe(true);
    expect(has(f.calls, "tenants", "eq", "status", "active")).toBe(true);
  });
  test("error de base en una ONG que no es la heredada: null, nunca SITE_URL", async () => {
    const f = fake({ tenant_domains: { data: null, error: { message: "x" } }, tenants: { data: null } });
    expect(await getTenantSiteBase(B, f.client)).toBeNull();
  });
  test("ONG B sin dominio ni slug resoluble: null aun con SITE_URL seteado", async () => {
    const f = fake({ tenant_domains: { data: null }, tenants: { data: null } });
    expect(await getTenantSiteBase(B, f.client)).toBeNull();
  });
  test("MIONG_ROOT_DOMAIN ausente: null para B", async () => {
    vi.stubEnv("MIONG_ROOT_DOMAIN", "");
    const f = fake({ tenant_domains: { data: null }, tenants: { data: { slug: "ong-b" } } });
    expect(await getTenantSiteBase(B, f.client)).toBeNull();
  });
  test("ONG heredada sin host resoluble: usa SITE_URL del entorno", async () => {
    const f = fake({ tenant_domains: { data: null }, tenants: { data: null } });
    expect(await getTenantSiteBase(LEGACY_INTEGRATION_TENANT_ID, f.client)).toBe("https://tgg.example");
  });
  test("en desarrollo, cualquier ONG sin host cae a localhost", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SITE_URL", "");
    const f = fake({ tenant_domains: { data: null }, tenants: { data: null } });
    expect(await getTenantSiteBase(B, f.client)).toBe("http://localhost:3000");
  });
});

describe("getTenantSiteBase: ONG activa y caché de proceso", () => {
  const A = "00000000-0000-4000-8000-0000000000aa";
  const countFrom = (calls: Call[]) => calls.filter((c) => c.op === "select").length;

  test("la rama de dominio verificado filtra por tenants.status = active", async () => {
    const f = fake({ tenant_domains: { data: { hostname: "club-b.com.ar" } }, tenants: { data: null } });
    await getTenantSiteBase(B, f.client);
    expect(has(f.calls, "tenant_domains", "eq", "tenants.status", "active")).toBe(true);
  });
  // SOLO UNITARIO: el fake devuelve null por construcción, no prueba el filtro real. La cobertura contra PostgREST
  // está en supabase/tests/isolation/site-base.db.test.ts.
  test("[solo unitario] ONG suspendida con dominio verificado: sin fila de dominio no hay dominio", async () => {
    const f = fake({ tenant_domains: { data: null }, tenants: { data: null } });
    expect(await getTenantSiteBase(B, f.client)).toBeNull();
  });

  test("dos llamadas seguidas hacen las consultas una sola vez", async () => {
    const f = fake({ tenant_domains: { data: { hostname: "club-b.com.ar" } }, tenants: { data: null } });
    hoisted.client = f.client;
    expect(await getTenantSiteBase(B)).toBe("https://club-b.com.ar");
    const n = countFrom(f.calls);
    expect(n).toBeGreaterThan(0);
    expect(await getTenantSiteBase(B)).toBe("https://club-b.com.ar");
    expect(countFrom(f.calls)).toBe(n);
  });

  test("pasados 30 s vuelve a consultar", async () => {
    vi.useFakeTimers();
    const f = fake({ tenant_domains: { data: { hostname: "club-b.com.ar" } }, tenants: { data: null } });
    hoisted.client = f.client;
    await getTenantSiteBase(B);
    const n = countFrom(f.calls);
    vi.advanceTimersByTime(29_000);
    await getTenantSiteBase(B);
    expect(countFrom(f.calls)).toBe(n);
    vi.advanceTimersByTime(2_000);
    await getTenantSiteBase(B);
    expect(countFrom(f.calls)).toBeGreaterThan(n);
  });

  test("la caché no mezcla ONG (A/B/A/B)", async () => {
    const byTenant: Record<string, string> = { [A]: "club-a.com.ar", [B]: "club-b.com.ar" };
    let current = "";
    const client = {
      from: (t: string) => {
        const chain: unknown = new Proxy({}, {
          get: (_o, k: string) =>
            k === "maybeSingle"
              ? async () => ({ data: t === "tenant_domains" ? { hostname: byTenant[current] } : null, error: null })
              : (...args: unknown[]) => {
                  if (k === "eq" && args[0] === "tenant_id") current = args[1] as string;
                  return chain;
                },
        });
        return chain;
      },
    };
    hoisted.client = client;
    const got = [await getTenantSiteBase(A), await getTenantSiteBase(B), await getTenantSiteBase(A), await getTenantSiteBase(B)];
    expect(got).toEqual(["https://club-a.com.ar", "https://club-b.com.ar", "https://club-a.com.ar", "https://club-b.com.ar"]);
  });

  test("un error de base no se cachea", async () => {
    const bad = fake({ tenant_domains: { data: null, error: { message: "x" } }, tenants: { data: null } });
    hoisted.client = bad.client;
    expect(await getTenantSiteBase(B)).toBeNull();
    const good = fake({ tenant_domains: { data: { hostname: "club-b.com.ar" } }, tenants: { data: null } });
    hoisted.client = good.client;
    expect(await getTenantSiteBase(B)).toBe("https://club-b.com.ar");
  });
});
