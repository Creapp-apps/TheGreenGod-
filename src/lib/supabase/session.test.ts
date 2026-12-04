import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const TGG = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";

type CookieHandler = { getAll: () => { name: string; value: string }[]; setAll: (c: { name: string; value: string; options?: object }[]) => void };
let cookies: CookieHandler;

const getClaims = vi.fn();
const refreshSession = vi.fn();
const signOut = vi.fn();
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _key: string, opts: { cookies: CookieHandler }) => {
    cookies = opts.cookies;
    return { auth: { getClaims, refreshSession, signOut } };
  },
}));

const resolveRequestTenant = vi.fn();
vi.mock("@/lib/tenant/resolve", () => ({ resolveRequestTenant: () => resolveRequestTenant() }));

import { resetProxyTenantCache, updateSession } from "./session";

const req = (path: string) => new NextRequest(new URL(path, "http://localhost:3000"));
const claims = (tenantId?: string) => ({ data: { claims: { sub: "u1", app_metadata: tenantId ? { tenant_id: tenantId } : {} } }, error: null });
const isLoginRedirect = (res: Response) => res.status === 307 && new URL(res.headers.get("location")!).pathname === "/login";

describe("updateSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    resetProxyTenantCache();
    resolveRequestTenant.mockResolvedValue({ id: TGG, slug: "the-green-god", name: "The Green God" });
    signOut.mockImplementation(async () => {
      cookies.setAll([{ name: "sb-auth", value: "", options: { maxAge: 0 } }]);
      return { error: null };
    });
  });

  it("sin sesión en /admin redirige a /login", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    const res = await updateSession(req("/admin/leads"));
    expect(isLoginRedirect(res)).toBe(true);
    expect(refreshSession).not.toHaveBeenCalled();
  });

  it("con la ONG correcta deja pasar sin refrescar ni cerrar sesión", async () => {
    getClaims.mockResolvedValue(claims(TGG));
    const res = await updateSession(req("/admin"));
    expect(res.status).toBe(200);
    expect(refreshSession).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("JWT sin tenant_id: refresca la sesión UNA vez, propaga las cookies nuevas y sigue", async () => {
    getClaims.mockResolvedValue(claims());
    refreshSession.mockImplementation(async () => {
      cookies.setAll([{ name: "sb-auth", value: "nuevo", options: { path: "/" } }]);
      return { data: { session: { user: { app_metadata: { tenant_id: TGG } } } }, error: null };
    });
    const res = await updateSession(req("/admin"));
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
    expect(res.cookies.get("sb-auth")?.value).toBe("nuevo");
    expect(signOut).not.toHaveBeenCalled();
  });

  it("JWT sin tenant_id que sigue sin tenant tras refrescar: cierra sesión y redirige a /login", async () => {
    getClaims.mockResolvedValue(claims());
    refreshSession.mockResolvedValue({ data: { session: { user: { app_metadata: {} } } }, error: null });
    const res = await updateSession(req("/admin"));
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(isLoginRedirect(res)).toBe(true);
    // la cookie borrada por signOut viaja en la redirección
    expect(res.cookies.get("sb-auth")?.value).toBe("");
  });

  it("refresco fallido (sin sesión): cierra sesión y redirige a /login", async () => {
    getClaims.mockResolvedValue(claims());
    refreshSession.mockResolvedValue({ data: { session: null, user: null }, error: { message: "invalid refresh token" } });
    const res = await updateSession(req("/admin"));
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(isLoginRedirect(res)).toBe(true);
    expect(res.cookies.get("sb-auth")?.value).toBe("");
  });

  it("tenant_id de otra ONG: cierra sesión local y redirige a /login", async () => {
    getClaims.mockResolvedValue(claims(OTHER));
    const res = await updateSession(req("/admin/leads"));
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(isLoginRedirect(res)).toBe(true);
    expect(refreshSession).not.toHaveBeenCalled();
  });

  it("refresca, pero el JWT nuevo es de otra ONG: cierra sesión y redirige", async () => {
    getClaims.mockResolvedValue(claims());
    refreshSession.mockResolvedValue({ data: { session: { user: { app_metadata: { tenant_id: OTHER } } } }, error: null });
    const res = await updateSession(req("/admin"));
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(isLoginRedirect(res)).toBe(true);
  });

  it("bajo /plataforma no chequea la ONG (ni refresca ni resuelve)", async () => {
    getClaims.mockResolvedValue(claims(OTHER));
    const res = await updateSession(req("/plataforma/ongs"));
    expect(res.status).toBe(200);
    expect(resolveRequestTenant).not.toHaveBeenCalled();
    expect(refreshSession).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("sin sesión bajo /plataforma redirige a /plataforma/login (no a /login)", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    for (const path of ["/plataforma", "/plataforma/mfa", "/plataforma/ongs/x"]) {
      const res = await updateSession(req(path));
      expect(res.status, path).toBe(307);
      expect(new URL(res.headers.get("location")!).pathname, path).toBe("/plataforma/login");
    }
  });

  it("sin sesión, /plataforma/login pasa (no hay loop)", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    const res = await updateSession(req("/plataforma/login"));
    expect(res.status).toBe(200);
  });

  it("una sesión de _platform que entra a /admin se cierra (no es la ONG de la request)", async () => {
    getClaims.mockResolvedValue(claims("00000000-0000-4000-8000-0000000000ff"));
    const res = await updateSession(req("/admin"));
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(isLoginRedirect(res)).toBe(true);
  });

  it("/plataformas (otro prefijo) sí chequea la ONG", async () => {
    getClaims.mockResolvedValue(claims(OTHER));
    const res = await updateSession(req("/plataformas"));
    expect(isLoginRedirect(res)).toBe(true);
  });

  it("si no se puede resolver la ONG: 307 a /acceso-denegado, sin cerrar sesión y sin lanzar", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    getClaims.mockResolvedValue(claims(TGG));
    resolveRequestTenant.mockRejectedValue(new Error("resolveRequestTenant: la ONG no está activa (suspended)"));
    const res = await updateSession(req("/admin"));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/acceso-denegado");
    expect(signOut).not.toHaveBeenCalled();
    // log con texto fijo: sin el mensaje del error ni datos del usuario
    expect(err).toHaveBeenCalledWith("[proxy] no se pudo resolver la ONG de la request");
    err.mockRestore();
  });

  it("caché de la ONG: la segunda request dentro del TTL no consulta; vencido, sí", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    getClaims.mockResolvedValue(claims(TGG));
    await updateSession(req("/admin"));
    await updateSession(req("/admin/leads"));
    expect(resolveRequestTenant).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date("2030-01-01T00:00:31Z"));
    await updateSession(req("/admin"));
    expect(resolveRequestTenant).toHaveBeenCalledTimes(2);
  });

  it("caché: un error no se guarda (la request siguiente vuelve a consultar)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getClaims.mockResolvedValue(claims(TGG));
    resolveRequestTenant.mockRejectedValueOnce(new Error("db caída"));
    await updateSession(req("/admin"));
    const res = await updateSession(req("/admin"));
    expect(resolveRequestTenant).toHaveBeenCalledTimes(2);
    expect(res.status).toBe(200);
  });
});
