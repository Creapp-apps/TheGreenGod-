import { describe, expect, test } from "vitest";
import { classifyHost, hostConfigFromEnv, normalizeHost } from "./host";

const cfg = { rootDomain: "miong.com.ar", platformHost: "consola.miong.com.ar", devTenantSlug: null, production: true };

describe("normalizeHost", () => {
  test("minúsculas, sin puerto, sin punto final", () => {
    expect(normalizeHost("TGG.Miong.com.ar:443")).toBe("tgg.miong.com.ar");
    expect(normalizeHost("ong.org.")).toBe("ong.org");
  });
  test("rechaza basura", () => {
    for (const h of ["", " ", "a b.com", "ong.org/x", "user@ong.org", "ong..org", "-ong.org", null, undefined, "x".repeat(254)])
      expect(normalizeHost(h as string)).toBeNull();
  });
});

describe("classifyHost", () => {
  test("subdominio, dominio propio, plataforma", () => {
    expect(classifyHost("tgg.miong.com.ar", cfg)).toEqual({ kind: "subdomain", slug: "tgg" });
    expect(classifyHost("ong.org", cfg)).toEqual({ kind: "custom", hostname: "ong.org" });
    expect(classifyHost("consola.miong.com.ar", cfg)).toEqual({ kind: "platform" });
  });
  test("raíz, www, dos niveles, slug inválido o reservado → unknown", () => {
    for (const h of ["miong.com.ar", "www.miong.com.ar", "a.b.miong.com.ar", "admin.miong.com.ar", "x--y.miong.com.ar"])
      expect(classifyHost(h, cfg)).toEqual({ kind: "unknown" });
  });
  test("IP y localhost en producción → unknown", () => {
    for (const h of ["127.0.0.1", "localhost", "10.0.0.1", "[::1]"]) expect(classifyHost(h, cfg)).toEqual({ kind: "unknown" });
  });
  test("host nulo o inválido → unknown", () => {
    expect(classifyHost(null, cfg)).toEqual({ kind: "unknown" });
    expect(classifyHost("a b", cfg)).toEqual({ kind: "unknown" });
  });
  test("en desarrollo localhost y 127.0.0.1 → DEV_TENANT_SLUG; a.localhost → slug a", () => {
    const dev = { rootDomain: "localhost", platformHost: "plataforma.localhost", devTenantSlug: "the-green-god", production: false };
    expect(classifyHost("localhost:3000", dev)).toEqual({ kind: "subdomain", slug: "the-green-god" });
    expect(classifyHost("127.0.0.1", dev)).toEqual({ kind: "subdomain", slug: "the-green-god" });
    expect(classifyHost("ong-a.localhost", dev)).toEqual({ kind: "subdomain", slug: "ong-a" });
    expect(classifyHost("plataforma.localhost", dev)).toEqual({ kind: "platform" });
  });
});

describe("hostConfigFromEnv", () => {
  const base = { MIONG_ROOT_DOMAIN: "miong.com.ar", PLATFORM_HOST: "c.miong.com.ar" };
  test("DEV_TENANT_SLUG se ignora en producción", () => {
    expect(hostConfigFromEnv({ ...base, NODE_ENV: "production", DEV_TENANT_SLUG: "x" }).devTenantSlug).toBeNull();
  });
  test("en desarrollo usa DEV_TENANT_SLUG o el slug por defecto", () => {
    expect(hostConfigFromEnv({ ...base, NODE_ENV: "development", DEV_TENANT_SLUG: "x" })).toMatchObject({ devTenantSlug: "x", production: false });
    expect(hostConfigFromEnv({ ...base, NODE_ENV: "development" }).devTenantSlug).toBe("the-green-god");
  });
  test("lanza si falta MIONG_ROOT_DOMAIN o PLATFORM_HOST", () => {
    expect(() => hostConfigFromEnv({ PLATFORM_HOST: "c.miong.com.ar" })).toThrow();
    expect(() => hostConfigFromEnv({ MIONG_ROOT_DOMAIN: "miong.com.ar" })).toThrow();
  });
});
