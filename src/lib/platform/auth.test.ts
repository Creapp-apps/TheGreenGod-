import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const P = "00000000-0000-4000-8000-0000000000ff";
const TGG = "00000000-0000-4000-8000-000000000001";

// ONG del pedido (getTenant). "throw": request sin header firmado.
let requestTenant: string = P;
vi.mock("@/lib/tenant/current", () => ({
  getTenant: async () => {
    if (requestTenant === "throw") throw new Error("sin header firmado");
    return { id: requestTenant, slug: "x", name: "X", host: "x.test" };
  },
}));
beforeEach(() => {
  requestTenant = P;
});

const getUser = vi.fn();
const getAAL = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ auth: { getUser, mfa: { getAuthenticatorAssuranceLevel: getAAL } } }),
}));

const maybeSingle = vi.fn();
const eq = vi.fn(() => ({ maybeSingle }));
const select = vi.fn(() => ({ eq }));
const from = vi.fn(() => ({ select }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));

const redirect = vi.fn((path: string) => {
  throw new Error(`REDIRECT:${path}`);
});
const notFound = vi.fn(() => {
  throw new Error("NOT_FOUND");
});
vi.mock("next/navigation", () => ({ redirect: (p: string) => redirect(p), notFound: () => notFound() }));

import { requirePlatformAdmin, requirePlatformRole, requirePlatformSession } from "./auth";

const user = (tenantId: string | undefined, id = "admin-1") => ({
  data: { user: { id, app_metadata: tenantId ? { tenant_id: tenantId } : {} } },
  error: null,
});
const aal = (currentLevel: string | null, nextLevel: string | null = currentLevel) => ({
  data: { currentLevel, nextLevel, currentAuthenticationMethods: [] },
  error: null,
});

describe("requirePlatformAdmin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue(user(P));
    getAAL.mockResolvedValue(aal("aal2"));
    maybeSingle.mockResolvedValue({ data: { role: "owner" }, error: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("sin sesión: a /plataforma/login", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "no session" } });
    await expect(requirePlatformAdmin()).rejects.toThrow("REDIRECT:/plataforma/login");
  });

  it("usuario de una ONG (aunque tenga aal2): a /plataforma/login, sin consultar platform_admins", async () => {
    getUser.mockResolvedValue(user(TGG));
    await expect(requirePlatformAdmin()).rejects.toThrow("REDIRECT:/plataforma/login");
    expect(from).not.toHaveBeenCalled();
  });

  it("sesión sin tenant: a /plataforma/login", async () => {
    getUser.mockResolvedValue(user(undefined));
    await expect(requirePlatformAdmin()).rejects.toThrow("REDIRECT:/plataforma/login");
  });

  it("sesión de _platform sin fila en platform_admins: a /plataforma/login", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(requirePlatformAdmin()).rejects.toThrow("REDIRECT:/plataforma/login");
    expect(from).toHaveBeenCalledWith("platform_admins");
    expect(eq).toHaveBeenCalledWith("auth_user_id", "admin-1");
  });

  it("error al consultar platform_admins: a /plataforma/login", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { code: "XX000" } });
    await expect(requirePlatformAdmin()).rejects.toThrow("REDIRECT:/plataforma/login");
  });

  it("superadmin con aal1: a /plataforma/mfa", async () => {
    getAAL.mockResolvedValue(aal("aal1", "aal2"));
    await expect(requirePlatformAdmin()).rejects.toThrow("REDIRECT:/plataforma/mfa");
  });

  it("superadmin sin factor (aal1 → aal1): a /plataforma/mfa para enrolar", async () => {
    getAAL.mockResolvedValue(aal("aal1", "aal1"));
    await expect(requirePlatformAdmin()).rejects.toThrow("REDIRECT:/plataforma/mfa");
  });

  it("error al leer el nivel de aseguramiento: a /plataforma/mfa", async () => {
    getAAL.mockResolvedValue({ data: null, error: { message: "x" } });
    await expect(requirePlatformAdmin()).rejects.toThrow("REDIRECT:/plataforma/mfa");
  });

  it("sesión _platform en host de ONG → /plataforma/login aunque tenga aal2 y fila en platform_admins", async () => {
    requestTenant = TGG;
    await expect(requirePlatformAdmin()).rejects.toThrow("REDIRECT:/plataforma/login");
    expect(from).not.toHaveBeenCalled();
  });

  it("sin ONG del pedido (getTenant lanza): /plataforma/login, sin consultar platform_admins", async () => {
    requestTenant = "throw";
    await expect(requirePlatformAdmin()).rejects.toThrow("REDIRECT:/plataforma/login");
    expect(from).not.toHaveBeenCalled();
  });

  it("superadmin con aal2: acceso, devuelve id y rol", async () => {
    await expect(requirePlatformAdmin()).resolves.toEqual({ id: "admin-1", role: "owner" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("rol readonly pasa, pero se devuelve el rol", async () => {
    maybeSingle.mockResolvedValue({ data: { role: "readonly" }, error: null });
    await expect(requirePlatformAdmin()).resolves.toEqual({ id: "admin-1", role: "readonly" });
  });

  it("rol desconocido en la base: a /plataforma/login", async () => {
    maybeSingle.mockResolvedValue({ data: { role: "god" }, error: null });
    await expect(requirePlatformAdmin()).rejects.toThrow("REDIRECT:/plataforma/login");
  });
});

describe("requirePlatformSession (pantalla de MFA)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue(user(P));
    maybeSingle.mockResolvedValue({ data: { role: "support" }, error: null });
  });

  it("superadmin con aal1: devuelve id, rol y niveles (no exige aal2)", async () => {
    getAAL.mockResolvedValue(aal("aal1", "aal2"));
    await expect(requirePlatformSession()).resolves.toEqual({ id: "admin-1", role: "support", currentLevel: "aal1", nextLevel: "aal2" });
  });

  it("usuario de una ONG: a /plataforma/login", async () => {
    getUser.mockResolvedValue(user(TGG));
    await expect(requirePlatformSession()).rejects.toThrow("REDIRECT:/plataforma/login");
  });

  it("sesión _platform en host de ONG: a /plataforma/login", async () => {
    requestTenant = TGG;
    getAAL.mockResolvedValue(aal("aal1", "aal2"));
    await expect(requirePlatformSession()).rejects.toThrow("REDIRECT:/plataforma/login");
  });
});

describe("requirePlatformRole", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue(user(P));
    getAAL.mockResolvedValue(aal("aal2"));
  });

  it("rol en la lista: devuelve id y rol", async () => {
    maybeSingle.mockResolvedValue({ data: { role: "support" }, error: null });
    await expect(requirePlatformRole("owner", "support")).resolves.toEqual({ id: "admin-1", role: "support" });
    expect(notFound).not.toHaveBeenCalled();
  });

  it("rol fuera de la lista (readonly en una acción de owner): 404, sin redirigir", async () => {
    maybeSingle.mockResolvedValue({ data: { role: "readonly" }, error: null });
    await expect(requirePlatformRole("owner")).rejects.toThrow("NOT_FOUND");
    expect(redirect).not.toHaveBeenCalled();
  });

  it("primero exige todo lo de requirePlatformAdmin (aal1 → /plataforma/mfa)", async () => {
    maybeSingle.mockResolvedValue({ data: { role: "owner" }, error: null });
    getAAL.mockResolvedValue(aal("aal1", "aal2"));
    await expect(requirePlatformRole("owner")).rejects.toThrow("REDIRECT:/plataforma/mfa");
  });
});
