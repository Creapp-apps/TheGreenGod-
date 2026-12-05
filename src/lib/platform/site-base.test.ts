import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => ({}) }));

import { getTenantSiteBase } from "@/lib/platform/tenants";

/** Cliente falso: cada tabla responde a cualquier cadena de filtros con su resultado. */
function fake(tables: Record<string, { data: unknown; error?: { message: string } | null }>) {
  const chain = (t: string): unknown =>
    new Proxy({}, { get: (_o, k) => (k === "maybeSingle" ? async () => ({ data: tables[t].data, error: tables[t].error ?? null }) : () => chain(t)) });
  return { from: (t: string) => chain(t) } as never;
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("MIONG_ROOT_DOMAIN", "miong.test");
  vi.stubEnv("PLATFORM_HOST", "app.miong.test");
  vi.stubEnv("SITE_URL", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe("getTenantSiteBase", () => {
  test("dominio propio verificado y principal", async () => {
    expect(await getTenantSiteBase("t-custom", fake({ tenant_domains: { data: { hostname: "club-b.com.ar" } }, tenants: { data: null } }))).toBe("https://club-b.com.ar");
  });
  test("sin dominio propio: subdominio de la ONG", async () => {
    expect(await getTenantSiteBase("t-sub", fake({ tenant_domains: { data: null }, tenants: { data: { slug: "ong-b" } } }))).toBe("https://ong-b.miong.test");
  });
  test("sin nada y sin SITE_URL: null (nunca un literal)", async () => {
    expect(await getTenantSiteBase("t-none", fake({ tenant_domains: { data: null }, tenants: { data: null } }))).toBeNull();
  });
  test("error de base: cae a SITE_URL o null, nunca a otra ONG", async () => {
    expect(await getTenantSiteBase("t-err", fake({ tenant_domains: { data: null, error: { message: "x" } }, tenants: { data: null } }))).toBeNull();
  });
});
