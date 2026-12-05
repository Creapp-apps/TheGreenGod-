import { beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  sub: "u1" as string | null,
  email: "a@b.c" as string | undefined,
  appMeta: { tenant_id: "00000000-0000-4000-8000-000000000001" } as Record<string, unknown> | undefined,
  profile: null as null | Record<string, unknown>,
  extraColumnsMissing: false,
  transientError: false,
  redirected: null as string | null,
  // ONG del pedido (getTenant). "throw" simula un request sin header firmado (fuera del matcher del proxy).
  tenant: "00000000-0000-4000-8000-000000000001" as string | "throw",
}));

const signOut = vi.fn(async (o?: unknown) => ({ error: null, o }));
const profilesQuery = vi.fn();

vi.mock("@/lib/tenant/current", () => {
  class TenantResolutionError extends Error {}
  return {
    TenantResolutionError,
    getTenant: async () => {
      if (state.tenant === "throw") throw new TenantResolutionError("sin header firmado");
      return { id: state.tenant, slug: "x", name: "X", host: "x.test" };
    },
  };
});

vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(f: T) => f }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    state.redirected = to;
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    auth: { signOut: (o: unknown) => signOut(o), getClaims: async () => ({ data: state.sub ? { claims: { sub: state.sub, email: state.email, app_metadata: state.appMeta } } : null }) },
    from: (t: string) => {
      profilesQuery(t);
      let cols = "";
      const b: Record<string, unknown> = {};
      b.select = (c: string) => {
        cols = c;
        return b;
      };
      b.eq = () => b;
      b.maybeSingle = async () => {
        if (state.transientError && cols.includes("doctor_id")) {
          return { data: null, error: { code: "08006", message: "connection failure" } };
        }
        if (state.extraColumnsMissing && cols.includes("doctor_id")) {
          return { data: null, error: { code: "42703", message: "column does not exist" } };
        }
        return { data: state.profile, error: null };
      };
      return b;
    },
  }),
}));

import {
  canProfile,
  getSessionProfile,
  getVerifiedProfile,
  getVerifiedSession,
  requireAnyPermission,
  requirePermission,
  requireStaff,
  requireUser,
} from "./roles";

beforeEach(() => {
  state.sub = "u1";
  state.email = "a@b.c";
  state.appMeta = { tenant_id: "00000000-0000-4000-8000-000000000001" };
  state.profile = null;
  state.extraColumnsMissing = false;
  state.transientError = false;
  state.redirected = null;
  state.tenant = "00000000-0000-4000-8000-000000000001";
  signOut.mockClear();
  profilesQuery.mockClear();
});

const prof = (over: Record<string, unknown>) => ({ id: "u1", full_name: "Ana", doctor_id: null, active: true, ...over });

describe("getSessionProfile", () => {
  test("rol legado admin -> presidente", async () => {
    state.profile = prof({ role: "admin" });
    expect((await getSessionProfile())?.role).toBe("presidente");
  });
  test("rol desconocido o sin perfil -> null", async () => {
    state.profile = prof({ role: "root" });
    expect(await getSessionProfile()).toBeNull();
    state.profile = null;
    expect(await getSessionProfile()).toBeNull();
  });
  test("antes de la migración 0024 (sin doctor_id/active) igual resuelve", async () => {
    state.extraColumnsMissing = true;
    state.profile = { id: "u1", role: "agente", full_name: "Ana" };
    const p = await getSessionProfile();
    expect(p).toMatchObject({ role: "administracion", doctor_id: null, active: true });
  });
});

describe("ONG del perfil (claims.app_metadata.tenant_id)", () => {
  test("el perfil trae tenantId del JWT", async () => {
    state.profile = prof({ role: "presidente" });
    expect(await getSessionProfile()).toMatchObject({ tenantId: "00000000-0000-4000-8000-000000000001" });
  });
  test("sin tenant_id, o si no es un uuid: sesión local cerrada y a /login (nunca se asume la ONG por defecto)", async () => {
    state.profile = prof({ role: "presidente" });
    for (const meta of [undefined, {}, { tenant_id: "no-es-uuid" }]) {
      state.appMeta = meta as Record<string, unknown> | undefined;
      signOut.mockClear();
      await expect(getSessionProfile()).rejects.toThrow("REDIRECT:/login");
      expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    }
    await expect(requirePermission("roles")).rejects.toThrow("REDIRECT:/login");
    expect(profilesQuery).not.toHaveBeenCalled();
  });
});

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const PLATFORM = "00000000-0000-4000-8000-0000000000ff";

describe("puerta F3: la ONG del JWT tiene que ser la del pedido (route handlers y Server Actions fuera del matcher)", () => {
  test("JWT de A con ONG del pedido B → signOut local y redirect /login, sin leer profiles", async () => {
    state.appMeta = { tenant_id: A };
    state.tenant = B;
    state.profile = prof({ role: "presidente" });
    await expect(getSessionProfile()).rejects.toThrow("REDIRECT:/login");
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(profilesQuery).not.toHaveBeenCalled();
    await expect(requirePermission("roles")).rejects.toThrow("REDIRECT:/login");
    await expect(requireUser()).rejects.toThrow("REDIRECT:/login");
  });
  test("comparación sin importar mayúsculas del uuid", async () => {
    state.appMeta = { tenant_id: A.toUpperCase() };
    state.tenant = A;
    state.profile = prof({ role: "presidente" });
    expect(await getSessionProfile()).toMatchObject({ tenantId: A });
    expect(signOut).not.toHaveBeenCalled();
  });
  test("misma ONG: perfil normal y sin signOut", async () => {
    state.appMeta = { tenant_id: A };
    state.tenant = A;
    state.profile = prof({ role: "presidente" });
    expect(await getSessionProfile()).toMatchObject({ role: "presidente", tenantId: A });
    expect(signOut).not.toHaveBeenCalled();
  });
  test("getTenant lanza (sin header firmado) → /acceso-denegado sin signOut ni consulta", async () => {
    state.tenant = "throw";
    state.profile = prof({ role: "presidente" });
    await expect(getSessionProfile()).rejects.toThrow("REDIRECT:/acceso-denegado");
    await expect(requirePermission("roles")).rejects.toThrow("REDIRECT:/acceso-denegado");
    await expect(requireStaff()).rejects.toThrow("REDIRECT:/acceso-denegado");
    expect(signOut).not.toHaveBeenCalled();
    expect(profilesQuery).not.toHaveBeenCalled();
  });
  test("sesión de _platform en host de ONG → denegada y sesión local cerrada", async () => {
    state.appMeta = { tenant_id: PLATFORM };
    state.tenant = A;
    await expect(requireUser()).rejects.toThrow("REDIRECT:/login");
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });
  test("sesión de ONG en el host de plataforma → denegada y sesión local cerrada", async () => {
    state.appMeta = { tenant_id: A };
    state.tenant = PLATFORM;
    await expect(getSessionProfile()).rejects.toThrow("REDIRECT:/login");
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(profilesQuery).not.toHaveBeenCalled();
  });
  test("sesión de _platform en el host de plataforma: no hay perfil de ONG (no lee profiles)", async () => {
    state.appMeta = { tenant_id: PLATFORM };
    state.tenant = PLATFORM;
    state.profile = prof({ role: "presidente" });
    expect(await getSessionProfile()).toBeNull();
    expect(profilesQuery).not.toHaveBeenCalled();
    await expect(requireStaff()).rejects.toThrow("REDIRECT:/acceso-denegado");
  });
  test("sin sesión: /login sin consultar la ONG ni cerrar nada", async () => {
    state.sub = null;
    state.tenant = "throw";
    await expect(requireUser()).rejects.toThrow("REDIRECT:/login");
    expect(signOut).not.toHaveBeenCalled();
  });
});

describe("getVerifiedSession / getVerifiedProfile (sin redirect, para route handlers)", () => {
  test("misma ONG: devuelve la sesión y el perfil", async () => {
    state.appMeta = { tenant_id: A.toUpperCase() };
    state.tenant = A;
    state.profile = prof({ role: "presidente" });
    expect(await getVerifiedSession()).toMatchObject({ id: "u1", tenantId: A });
    expect(await getVerifiedProfile()).toMatchObject({ role: "presidente", tenantId: A });
    expect(signOut).not.toHaveBeenCalled();
  });
  test("sin sesión → null, sin signOut", async () => {
    state.sub = null;
    expect(await getVerifiedSession()).toBeNull();
    expect(await getVerifiedProfile()).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
  });
  test("JWT de A con host de B → null, signOut local y sin leer profiles", async () => {
    state.appMeta = { tenant_id: A };
    state.tenant = B;
    expect(await getVerifiedSession()).toBeNull();
    expect(await getVerifiedProfile()).toBeNull();
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(profilesQuery).not.toHaveBeenCalled();
  });
  test("JWT sin tenant → null y signOut local", async () => {
    state.appMeta = {};
    expect(await getVerifiedSession()).toBeNull();
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });
  test("_platform en host de ONG y ONG en host de plataforma → null y signOut", async () => {
    state.appMeta = { tenant_id: PLATFORM };
    state.tenant = A;
    expect(await getVerifiedSession()).toBeNull();
    state.appMeta = { tenant_id: A };
    state.tenant = PLATFORM;
    expect(await getVerifiedSession()).toBeNull();
    expect(signOut).toHaveBeenCalledTimes(2);
  });
  test("getTenant lanza → null sin signOut ni consulta", async () => {
    state.tenant = "throw";
    expect(await getVerifiedSession()).toBeNull();
    expect(await getVerifiedProfile()).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
    expect(profilesQuery).not.toHaveBeenCalled();
  });
  test("_platform en el host de plataforma: sesión sí, perfil de ONG no", async () => {
    state.appMeta = { tenant_id: PLATFORM };
    state.tenant = PLATFORM;
    state.profile = prof({ role: "presidente" });
    expect(await getVerifiedSession()).toMatchObject({ tenantId: PLATFORM });
    expect(await getVerifiedProfile()).toBeNull();
    expect(profilesQuery).not.toHaveBeenCalled();
  });
});

describe("requireUser", () => {
  test("nunca expone el alias de Auth como email", async () => {
    state.email = "u_aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee@t-000000000000.id.miong.invalid";
    expect((await requireUser()).email).toBeNull();
    state.email = "a@b.c";
    expect((await requireUser()).email).toBe("a@b.c");
  });
});

describe("fallback anterior a 0024", () => {
  test("un error transitorio NO asume perfil activo", async () => {
    state.transientError = true;
    state.profile = { id: "u1", role: "presidente", full_name: "Ana" };
    expect(await getSessionProfile()).toBeNull();
  });
});

describe("requireStaff / requirePermission", () => {
  test("paciente no entra", async () => {
    state.profile = prof({ role: "paciente" });
    await expect(requireStaff()).rejects.toThrow("REDIRECT:/acceso-denegado");
  });
  test("desactivado no entra, ni siendo presidente", async () => {
    state.profile = prof({ role: "presidente", active: false });
    await expect(requirePermission("ajustes")).rejects.toThrow("REDIRECT:/acceso-denegado");
  });
  test("sin perfil redirige", async () => {
    await expect(requireStaff()).rejects.toThrow("REDIRECT:/acceso-denegado");
  });
  test("tesorería: finanzas sí, expedientes no", async () => {
    state.profile = prof({ role: "tesoreria" });
    await expect(requirePermission("finanzas")).resolves.toMatchObject({ role: "tesoreria" });
    await expect(requirePermission("expedientes.todos")).rejects.toThrow("REDIRECT:/acceso-denegado");
  });
  test("requireAnyPermission: médico pasa por turnos.propios", async () => {
    state.profile = prof({ role: "medico", doctor_id: "d1" });
    await expect(requireAnyPermission("turnos.todos", "turnos.propios")).resolves.toMatchObject({ doctor_id: "d1" });
  });
});

describe("canProfile", () => {
  test("falso con perfil nulo o inactivo", () => {
    expect(canProfile(null, "bandeja")).toBe(false);
    expect(canProfile({ id: "1", role: "presidente", full_name: null, doctor_id: null, active: false, tenantId: "t" }, "bandeja")).toBe(false);
    expect(canProfile({ id: "1", role: "presidente", full_name: null, doctor_id: null, active: true, tenantId: "t" }, "bandeja")).toBe(true);
  });
});
