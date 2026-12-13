import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const ALIAS = "u_aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee@t-111111112222.id.miong.invalid";

const getUser = vi.fn();
const signOut = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ auth: { getUser, signOut } }),
}));

const redirect = vi.fn((path: string) => {
  throw new Error(`REDIRECT:${path}`);
});
vi.mock("next/navigation", () => ({ redirect: (p: string) => redirect(p) }));

let headerMap: Record<string, string> = {};
vi.mock("next/headers", () => ({
  headers: async () => new Headers(headerMap),
}));

const authenticate = vi.fn();
vi.mock("@/lib/identity/login", async () => {
  const real = await vi.importActual<typeof import("@/lib/identity/login")>("@/lib/identity/login");
  return {
    clientIp: real.clientIp,
    closeLocalSession: real.closeLocalSession,
    authenticate: (...a: unknown[]) => authenticate(...a),
  };
});

// login.ts importa este módulo; se mockea para que el import real de clientIp no toque la red.
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => ({}) }));
const T = "00000000-0000-4000-8000-000000000001";
const resolveRequestTenant = vi.fn();
vi.mock("@/lib/tenant/resolve", () => ({ resolveRequestTenant: () => resolveRequestTenant() }));

const order: string[] = [];
const closePanelSession = vi.fn(async (...args: unknown[]) => {
  void args;
  order.push("revoca");
});
vi.mock("@/lib/mcp/session-guard", () => ({ closePanelSession: (a: unknown) => closePanelSession(a) }));
const getVerifiedSession = vi.fn();
vi.mock("@/lib/auth/roles", () => ({ getVerifiedSession: () => getVerifiedSession() }));

import { signIn, signOut as signOutAction } from "./actions";

const CRED = "Email o contraseña incorrectos.";
const BLOCK = "Demasiados intentos. Probá de nuevo en unos minutos.";

function form(email: string, password: string) {
  const f = new FormData();
  f.set("email", email);
  f.set("password", password);
  return f;
}

describe("signIn (server action)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    headerMap = { "x-forwarded-for": "1.2.3.4, 10.0.0.1" };
    getUser.mockResolvedValue({ data: { user: null } });
    signOut.mockResolvedValue({ error: null });
    resolveRequestTenant.mockResolvedValue({ id: T, slug: "tgg", name: "TGG" });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("campos vacíos", async () => {
    await expect(signIn(undefined, form("", ""))).resolves.toEqual({ error: "Completá email y contraseña." });
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("si ya hay sesión de esta ONG redirige a /admin", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u", app_metadata: { tenant_id: T } } } });
    await expect(signIn(undefined, form("a@b.com", "pw"))).rejects.toThrow("REDIRECT:/admin");
    expect(authenticate).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("sesión previa de otra ONG: la cierra (scope local) y sigue con el login, sin redirect", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u", app_metadata: { tenant_id: "otra" } } } });
    authenticate.mockResolvedValue({ ok: true });
    await expect(signIn(undefined, form("a@b.com", "pw"))).resolves.toEqual({ success: true });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(authenticate).toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("sesión previa sin tenant_id: la cierra y sigue con el login", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u", app_metadata: {} } } });
    authenticate.mockResolvedValue({ ok: false, error: "credenciales" });
    await expect(signIn(undefined, form("a@b.com", "pw"))).resolves.toEqual({ error: CRED });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("login OK devuelve success y pasa la primera IP de x-forwarded-for", async () => {
    authenticate.mockResolvedValue({ ok: true });
    await expect(signIn(undefined, form("a@b.com", "pw"))).resolves.toEqual({ success: true });
    expect(authenticate).toHaveBeenCalledWith({ email: "a@b.com", password: "pw", ip: "1.2.3.4" });
  });

  it("credenciales -> mensaje genérico", async () => {
    authenticate.mockResolvedValue({ ok: false, error: "credenciales" });
    await expect(signIn(undefined, form("a@b.com", "mala"))).resolves.toEqual({ error: CRED });
  });

  it("bloqueado -> mensaje de bloqueo, sin retryAfter ni IP en la respuesta", async () => {
    authenticate.mockResolvedValue({ ok: false, error: "bloqueado", retryAfterSec: 900 });
    const r = await signIn(undefined, form("a@b.com", "pw"));
    expect(r).toEqual({ error: BLOCK });
    expect(JSON.stringify(r)).not.toContain("1.2.3.4");
  });

  it("la respuesta nunca incluye el alias, ni siquiera si authenticate lanza un error que lo contiene", async () => {
    authenticate.mockRejectedValue(new Error(`fallo con ${ALIAS}`));
    const r = await signIn(undefined, form("a@b.com", "pw"));
    expect(r).toEqual({ error: CRED });
    expect(JSON.stringify(r)).not.toContain("miong.invalid");
    const logged = JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls);
    expect(logged).not.toContain("miong.invalid");
  });

  it("IP ausente en producción: falla cerrado sin intentar el login", async () => {
    vi.stubEnv("NODE_ENV", "production");
    headerMap = {};
    await expect(signIn(undefined, form("a@b.com", "pw"))).resolves.toEqual({ error: BLOCK });
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("IP inválida en producción: falla cerrado sin intentar el login", async () => {
    vi.stubEnv("NODE_ENV", "production");
    headerMap = { "x-forwarded-for": "no-es-ip" };
    await expect(signIn(undefined, form("a@b.com", "pw"))).resolves.toEqual({ error: BLOCK });
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("prefiere x-vercel-forwarded-for sobre x-forwarded-for", async () => {
    headerMap = { "x-vercel-forwarded-for": "9.9.9.9", "x-forwarded-for": "1.2.3.4" };
    authenticate.mockResolvedValue({ ok: true });
    await signIn(undefined, form("a@b.com", "pw"));
    expect(authenticate).toHaveBeenCalledWith({ email: "a@b.com", password: "pw", ip: "9.9.9.9" });
  });

  it("IP ausente en desarrollo: usa 0.0.0.0", async () => {
    vi.stubEnv("NODE_ENV", "development");
    headerMap = {};
    authenticate.mockResolvedValue({ ok: true });
    await signIn(undefined, form("a@b.com", "pw"));
    expect(authenticate).toHaveBeenCalledWith({ email: "a@b.com", password: "pw", ip: "0.0.0.0" });
  });
});

describe("signOut (server action)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    order.length = 0;
    signOut.mockImplementation(async () => {
      order.push("signOut");
    });
    getVerifiedSession.mockResolvedValue({ id: "u1", email: null, tenantId: T, sessionId: "s1" });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("revoca las conexiones MCP de la persona ANTES de cerrar la sesión y va al login", async () => {
    await expect(signOutAction()).rejects.toThrow("REDIRECT:/login");
    expect(closePanelSession).toHaveBeenCalledWith({ tenantId: T, userId: "u1", sessionId: "s1", reason: "cierre_sesion" });
    expect(order).toEqual(["revoca", "signOut"]);
  });

  it("sin sesión verificada igual cierra y redirige", async () => {
    getVerifiedSession.mockResolvedValue(null);
    await expect(signOutAction()).rejects.toThrow("REDIRECT:/login");
    expect(closePanelSession).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalled();
  });

  it("si la revocación falla, la sesión se cierra igual (no se deja al usuario adentro)", async () => {
    closePanelSession.mockRejectedValueOnce(new Error("db"));
    await expect(signOutAction()).rejects.toThrow("REDIRECT:/login");
    expect(signOut).toHaveBeenCalled();
  });
});
