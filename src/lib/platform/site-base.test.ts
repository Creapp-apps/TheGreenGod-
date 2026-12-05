import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => ({}) }));

import { LEGACY_INTEGRATION_TENANT_ID } from "@/lib/tenant/constants";
import { getTenantSiteBase } from "./tenants";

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
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("MIONG_ROOT_DOMAIN", "miong.test");
  vi.stubEnv("PLATFORM_HOST", "app.miong.test");
  vi.stubEnv("SITE_URL", "https://tgg.example");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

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
