import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const P = "00000000-0000-4000-8000-0000000000ff";
const TGG = "00000000-0000-4000-8000-000000000001";

const getUser = vi.fn();
const signOut = vi.fn();
const getAAL = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ auth: { getUser, signOut, mfa: { getAuthenticatorAssuranceLevel: getAAL } } }),
}));

const redirect = vi.fn((path: string) => {
  throw new Error(`REDIRECT:${path}`);
});
vi.mock("next/navigation", () => ({ redirect: (p: string) => redirect(p) }));

let headerMap: Record<string, string> = {};
vi.mock("next/headers", () => ({ headers: async () => new Headers(headerMap) }));

const authenticate = vi.fn();
vi.mock("@/lib/identity/login", async () => {
  const real = await vi.importActual<typeof import("@/lib/identity/login")>("@/lib/identity/login");
  return { clientIp: real.clientIp, closeLocalSession: real.closeLocalSession, authenticate: (...a: unknown[]) => authenticate(...a) };
});
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/tenant/resolve", () => ({ resolveRequestTenant: vi.fn() }));

import { platformSignIn, platformSignOut } from "./actions";

const CRED = "Email o contraseña incorrectos.";
const BLOCK = "Demasiados intentos. Probá de nuevo en unos minutos.";

function form(email: string, password: string) {
  const f = new FormData();
  f.set("email", email);
  f.set("password", password);
  return f;
}

describe("platformSignIn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    headerMap = { "x-forwarded-for": "1.2.3.4" };
    getUser.mockResolvedValue({ data: { user: null } });
    signOut.mockResolvedValue({ error: null });
    getAAL.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal2" }, error: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("campos vacíos: pide completarlos sin autenticar", async () => {
    await expect(platformSignIn(undefined, form("", ""))).resolves.toEqual({ error: "Completá email y contraseña." });
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("autentica contra el tenant _platform con la IP del pedido", async () => {
    authenticate.mockResolvedValue({ ok: true });
    await expect(platformSignIn(undefined, form("root@b.com", "pw"))).rejects.toThrow("REDIRECT:/plataforma/mfa");
    expect(authenticate).toHaveBeenCalledWith({ email: "root@b.com", password: "pw", ip: "1.2.3.4", tenantId: P });
  });

  it("éxito con aal1: a /plataforma/mfa; con aal2: a /plataforma", async () => {
    authenticate.mockResolvedValue({ ok: true });
    await expect(platformSignIn(undefined, form("root@b.com", "pw"))).rejects.toThrow("REDIRECT:/plataforma/mfa");
    getAAL.mockResolvedValue({ data: { currentLevel: "aal2", nextLevel: "aal2" }, error: null });
    await expect(platformSignIn(undefined, form("root@b.com", "pw"))).rejects.toThrow(/^REDIRECT:\/plataforma$/);
  });

  it("credenciales malas y bloqueo: los mismos mensajes genéricos que /login", async () => {
    authenticate.mockResolvedValue({ ok: false, error: "credenciales" });
    await expect(platformSignIn(undefined, form("root@b.com", "x"))).resolves.toEqual({ error: CRED });
    authenticate.mockResolvedValue({ ok: false, error: "bloqueado", retryAfterSec: 900 });
    await expect(platformSignIn(undefined, form("root@b.com", "x"))).resolves.toEqual({ error: BLOCK });
  });

  it("authenticate lanza: mensaje genérico y log sin datos", async () => {
    authenticate.mockRejectedValue(new Error("root@b.com boom"));
    await expect(platformSignIn(undefined, form("root@b.com", "pw"))).resolves.toEqual({ error: CRED });
    expect(JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls)).not.toContain("root@b.com");
  });

  it("una sesión abierta de una ONG se cierra antes de autenticar", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u", app_metadata: { tenant_id: TGG } } } });
    authenticate.mockResolvedValue({ ok: false, error: "credenciales" });
    await platformSignIn(undefined, form("root@b.com", "pw"));
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(authenticate).toHaveBeenCalled();
  });

  it("si ya hay sesión de _platform, no se vuelve a loguear: va al panel (que exige MFA)", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u", app_metadata: { tenant_id: P } } } });
    await expect(platformSignIn(undefined, form("root@b.com", "pw"))).rejects.toThrow(/^REDIRECT:\/plataforma$/);
    expect(authenticate).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("sin IP válida en producción falla cerrado", async () => {
    headerMap = {};
    vi.stubEnv("NODE_ENV", "production");
    try {
      await expect(platformSignIn(undefined, form("root@b.com", "pw"))).resolves.toEqual({ error: BLOCK });
      expect(authenticate).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("platformSignOut", () => {
  it("cierra la sesión y vuelve a /plataforma/login", async () => {
    signOut.mockResolvedValue({ error: null });
    await expect(platformSignOut()).rejects.toThrow("REDIRECT:/plataforma/login");
    expect(signOut).toHaveBeenCalled();
  });
});
