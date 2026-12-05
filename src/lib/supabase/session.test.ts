import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const TGG = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const PLATFORM = "00000000-0000-4000-8000-0000000000ff";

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

const raiseTenantAlert = vi.hoisted(() => vi.fn());
vi.mock("@/lib/platform/alerts", () => ({ raiseTenantAlert }));

import * as session from "./session";
import { updateSession } from "./session";

const req = (path: string) => new NextRequest(new URL(path, "http://localhost:3000"));
// La ONG ya la resolvió el proxy por Host: updateSession solo compara.
const ONG = { tenantId: TGG, platform: false };
const PLAT = { tenantId: PLATFORM, platform: true };
const claims = (tenantId?: string) => ({ data: { claims: { sub: "u1", app_metadata: tenantId ? { tenant_id: tenantId } : {} } }, error: null });
const redirectPath = (res: Response) => (res.status === 307 ? new URL(res.headers.get("location")!).pathname : null);
const isLoginRedirect = (res: Response) => redirectPath(res) === "/login";

describe("updateSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    raiseTenantAlert.mockReset().mockResolvedValue(undefined);
    signOut.mockImplementation(async () => {
      cookies.setAll([{ name: "sb-auth", value: "", options: { maxAge: 0 } }]);
      return { error: null };
    });
  });

  it("sin sesión en /admin redirige a /login", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    const res = await updateSession(req("/admin/leads"), ONG);
    expect(isLoginRedirect(res)).toBe(true);
    expect(refreshSession).not.toHaveBeenCalled();
  });

  it("con la ONG correcta deja pasar sin refrescar ni cerrar sesión", async () => {
    getClaims.mockResolvedValue(claims(TGG));
    const res = await updateSession(req("/admin"), ONG);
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
    const res = await updateSession(req("/admin"), ONG);
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
    expect(res.cookies.get("sb-auth")?.value).toBe("nuevo");
    expect(signOut).not.toHaveBeenCalled();
  });

  it("JWT sin tenant_id que sigue sin tenant tras refrescar: cierra sesión y redirige a /login", async () => {
    getClaims.mockResolvedValue(claims());
    refreshSession.mockResolvedValue({ data: { session: { user: { app_metadata: {} } } }, error: null });
    const res = await updateSession(req("/admin"), ONG);
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(isLoginRedirect(res)).toBe(true);
    // la cookie borrada por signOut viaja en la redirección
    expect(res.cookies.get("sb-auth")?.value).toBe("");
  });

  it("refresco fallido (sin sesión): cierra sesión y redirige a /login", async () => {
    getClaims.mockResolvedValue(claims());
    refreshSession.mockResolvedValue({ data: { session: null, user: null }, error: { message: "invalid refresh token" } });
    const res = await updateSession(req("/admin"), ONG);
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(isLoginRedirect(res)).toBe(true);
    expect(res.cookies.get("sb-auth")?.value).toBe("");
  });

  it("tenant_id de la misma ONG en mayúsculas: pasa sin cerrar sesión (mismo criterio que roles.ts)", async () => {
    getClaims.mockResolvedValue(claims(TGG.toUpperCase()));
    const res = await updateSession(req("/admin"), ONG);
    expect(res.status).toBe(200);
    expect(signOut).not.toHaveBeenCalled();
  });

  it("tenant_id que no es uuid: cuenta como sin ONG (refresca y, si sigue igual, cierra sesión)", async () => {
    getClaims.mockResolvedValue(claims("no-es-uuid"));
    refreshSession.mockResolvedValue({ data: { session: { user: { app_metadata: { tenant_id: "no-es-uuid" } } } }, error: null });
    const res = await updateSession(req("/admin"), ONG);
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(isLoginRedirect(res)).toBe(true);
  });

  it("sesión de otra ONG en este Host: alerta cross_tenant_session de la ONG del Host (no la del JWT) y se corta igual", async () => {
    raiseTenantAlert.mockRejectedValue(new Error("base caída")); // aunque el levantado fallara, la sesión se corta
    getClaims.mockResolvedValue(claims(OTHER));
    const res = await updateSession(req("/admin"), ONG);
    expect(raiseTenantAlert).toHaveBeenCalledWith({ kind: "cross_tenant_session", severity: "warning", tenantId: TGG });
    expect(isLoginRedirect(res)).toBe(true);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("tenant_id de otra ONG: cierra sesión local y redirige a /login", async () => {
    getClaims.mockResolvedValue(claims(OTHER));
    const res = await updateSession(req("/admin/leads"), ONG);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(isLoginRedirect(res)).toBe(true);
    expect(refreshSession).not.toHaveBeenCalled();
  });

  it("refresca, pero el JWT nuevo es de otra ONG: cierra sesión y redirige", async () => {
    getClaims.mockResolvedValue(claims());
    refreshSession.mockResolvedValue({ data: { session: { user: { app_metadata: { tenant_id: OTHER } } } }, error: null });
    const res = await updateSession(req("/admin"), ONG);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(isLoginRedirect(res)).toBe(true);
  });

  it("JWT de A en host de B → signOut local y 307 a /login", async () => {
    getClaims.mockResolvedValue(claims(TGG));
    const res = await updateSession(req("/admin"), { tenantId: OTHER, platform: false });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(isLoginRedirect(res)).toBe(true);
    expect(res.cookies.get("sb-auth")?.value).toBe("");
  });

  it("JWT de A en host de B también en una página pública: cierra la sesión local", async () => {
    getClaims.mockResolvedValue(claims(TGG));
    const res = await updateSession(req("/turnos"), { tenantId: OTHER, platform: false });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(isLoginRedirect(res)).toBe(true);
  });

  it("JWT de A en host de plataforma → signOut local y 307 a /plataforma/login", async () => {
    getClaims.mockResolvedValue(claims(TGG));
    const res = await updateSession(req("/plataforma/ongs"), PLAT);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(redirectPath(res)).toBe("/plataforma/login");
    expect(res.cookies.get("sb-auth")?.value).toBe("");
  });

  it("JWT de _platform en host de plataforma pasa sin refrescar ni cerrar sesión", async () => {
    getClaims.mockResolvedValue(claims(PLATFORM));
    const res = await updateSession(req("/plataforma"), PLAT);
    expect(res.status).toBe(200);
    expect(refreshSession).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("JWT sin tenant_id en host de plataforma que sigue sin tenant: cierra sesión y va a /plataforma/login", async () => {
    getClaims.mockResolvedValue(claims());
    refreshSession.mockResolvedValue({ data: { session: { user: { app_metadata: {} } } }, error: null });
    const res = await updateSession(req("/plataforma"), PLAT);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(redirectPath(res)).toBe("/plataforma/login");
  });

  it("una sesión de _platform en un host de ONG se cierra (no es la ONG de la request)", async () => {
    getClaims.mockResolvedValue(claims(PLATFORM));
    const res = await updateSession(req("/admin"), ONG);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(isLoginRedirect(res)).toBe(true);
  });

  it("sin sesión en host de plataforma: /plataforma/* redirige a /plataforma/login", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    for (const path of ["/plataforma", "/plataforma/mfa", "/plataforma/ongs/x"]) {
      expect(redirectPath(await updateSession(req(path), PLAT)), path).toBe("/plataforma/login");
    }
  });

  it("sin sesión, `/` en host de plataforma (se reescribe a /plataforma) también va a /plataforma/login", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    expect(redirectPath(await updateSession(req("/"), PLAT))).toBe("/plataforma/login");
  });

  it("sin sesión, /plataforma/login pasa (no hay loop)", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    const res = await updateSession(req("/plataforma/login"), PLAT);
    expect(res.status).toBe(200);
  });

  it("sin sesión, /plataforma/recuperar y /plataforma/invitacion/<token> pasan; prefijos parecidos no", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    for (const path of ["/plataforma/recuperar", "/plataforma/invitacion/tok"]) {
      expect((await updateSession(req(path), PLAT)).status, path).toBe(200);
    }
    for (const path of ["/plataforma/recuperarx", "/plataforma/invitaciones", "/plataforma/loginx"]) {
      expect(redirectPath(await updateSession(req(path), PLAT)), path).toBe("/plataforma/login");
    }
  });

  it("sin sesión en host de ONG: las páginas públicas y de cuenta pasan; /admin no", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    for (const path of ["/", "/turnos", "/login", "/recuperar", "/invitacion/tok", "/acceso-denegado", "/administracion"]) {
      expect((await updateSession(req(path), ONG)).status, path).toBe(200);
    }
    expect(isLoginRedirect(await updateSession(req("/admin/ajustes"), ONG))).toBe(true);
  });

  it("ya no existe resetProxyTenantCache ni PROXY_TENANT_TTL_MS", () => {
    expect("resetProxyTenantCache" in session).toBe(false);
    expect("PROXY_TENANT_TTL_MS" in session).toBe(false);
  });
});
