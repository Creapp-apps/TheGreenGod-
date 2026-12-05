import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// Headers del request simulado: lo que devolvería `await headers()` de next/headers.
let requestHeaders = new Headers();
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));

import { PLATFORM_TENANT_ID } from "./constants";
import { TenantResolutionError, getOngTenant, getTenant } from "./current";
import { resolveRequestTenant } from "./resolve";
import { writeTenantHeaders } from "./signed-header";

const secret = "s".repeat(32);
const A = { id: "00000000-0000-4000-8000-0000000000a1", slug: "ong-a", host: "ong-a.miong.com.ar", name: "ONG A" };
const B = { id: "00000000-0000-4000-8000-0000000000b2", slug: "ong-b", host: "ong-b.miong.com.ar", name: "ONG B" };
const PLATFORM = { id: PLATFORM_TENANT_ID, slug: "_platform", name: "MiONG", host: "app.miong.com.ar" };

const signedFor = (t: typeof A, host = t.host, extra: Record<string, string> = {}) => {
  const h = new Headers({ host, ...extra });
  writeTenantHeaders(h, t, secret);
  return h;
};

beforeEach(() => {
  vi.stubEnv("TENANT_HEADER_SECRET", secret);
  vi.stubEnv("MIONG_ROOT_DOMAIN", "miong.com.ar");
  vi.stubEnv("PLATFORM_HOST", "app.miong.com.ar");
  requestHeaders = new Headers();
});
afterEach(() => vi.unstubAllEnvs());

describe("getTenant", () => {
  it("devuelve la ONG del header firmado para ese Host", async () => {
    requestHeaders = signedFor(A);
    await expect(getTenant()).resolves.toEqual(A);
  });

  it("lanza TenantResolutionError sin headers firmados", async () => {
    requestHeaders = new Headers({ host: A.host });
    await expect(getTenant()).rejects.toBeInstanceOf(TenantResolutionError);
  });

  it("lanza si el cliente inyecta x-tenant-* sin firma válida", async () => {
    requestHeaders = new Headers({ host: A.host, "x-tenant-id": A.id, "x-tenant-slug": A.slug, "x-tenant-host": A.host, "x-tenant-name": A.name, "x-tenant-sig": "x".repeat(43) });
    await expect(getTenant()).rejects.toBeInstanceOf(TenantResolutionError);
  });

  it("lanza si el header firmado de A llega con Host de B", async () => {
    requestHeaders = signedFor(A, B.host);
    await expect(getTenant()).rejects.toBeInstanceOf(TenantResolutionError);
  });

  it("lanza si falta TENANT_HEADER_SECRET (falla cerrado, nunca cae a TGG)", async () => {
    requestHeaders = signedFor(A);
    vi.stubEnv("TENANT_HEADER_SECRET", "");
    await expect(getTenant()).rejects.toBeInstanceOf(TenantResolutionError);
  });

  it.each(["PLATFORM_HOST", "MIONG_ROOT_DOMAIN"])("lanza si falta %s aunque la firma sea válida", async (key) => {
    requestHeaders = signedFor(A);
    vi.stubEnv(key, "");
    await expect(getTenant()).rejects.toBeInstanceOf(TenantResolutionError);
  });

  it("en el host de plataforma devuelve el tenant _platform", async () => {
    requestHeaders = signedFor(PLATFORM);
    await expect(getTenant()).resolves.toEqual(PLATFORM);
  });

  it("lanza si el tenant _platform viene firmado para un host que no es el de plataforma", async () => {
    const fake = { ...PLATFORM, host: A.host };
    requestHeaders = signedFor(fake);
    await expect(getTenant()).rejects.toBeInstanceOf(TenantResolutionError);
  });

  it("lanza si en el host de plataforma viene firmada una ONG", async () => {
    const fake = { ...A, host: PLATFORM.host };
    requestHeaders = signedFor(fake);
    await expect(getTenant()).rejects.toBeInstanceOf(TenantResolutionError);
  });

  it("x-forwarded-host no cambia nada", async () => {
    requestHeaders = signedFor(A, A.host, { "x-forwarded-host": B.host, forwarded: `host=${B.host}`, "x-original-host": B.host });
    await expect(getTenant()).resolves.toEqual(A);
    // Y un Host de B con x-forwarded-host de A tampoco sirve para el header de A.
    requestHeaders = signedFor(A, B.host, { "x-forwarded-host": A.host });
    await expect(getTenant()).rejects.toBeInstanceOf(TenantResolutionError);
  });
});

describe("getOngTenant", () => {
  it("devuelve la ONG", async () => {
    requestHeaders = signedFor(A);
    await expect(getOngTenant()).resolves.toEqual(A);
  });

  it("lanza en el host de plataforma", async () => {
    requestHeaders = signedFor(PLATFORM);
    await expect(getOngTenant()).rejects.toBeInstanceOf(TenantResolutionError);
  });
});

describe("resolveRequestTenant", () => {
  it("devuelve { id, slug, name } de la ONG del Host", async () => {
    requestHeaders = signedFor(B);
    await expect(resolveRequestTenant()).resolves.toEqual({ id: B.id, slug: B.slug, name: B.name });
  });

  it("lanza sin header firmado (no cae a TGG)", async () => {
    requestHeaders = new Headers({ host: "the-green-god.miong.com.ar" });
    await expect(resolveRequestTenant()).rejects.toBeInstanceOf(TenantResolutionError);
  });

  it("lanza en el host de plataforma", async () => {
    requestHeaders = signedFor(PLATFORM);
    await expect(resolveRequestTenant()).rejects.toBeInstanceOf(TenantResolutionError);
  });
});
