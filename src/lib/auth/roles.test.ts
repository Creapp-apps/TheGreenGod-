import { beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  sub: "u1" as string | null,
  email: "a@b.c" as string | undefined,
  appMeta: { tenant_id: "00000000-0000-4000-8000-000000000001" } as Record<string, unknown> | undefined,
  profile: null as null | Record<string, unknown>,
  extraColumnsMissing: false,
  transientError: false,
  redirected: null as string | null,
}));

vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(f: T) => f }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    state.redirected = to;
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    auth: { getClaims: async () => ({ data: state.sub ? { claims: { sub: state.sub, email: state.email, app_metadata: state.appMeta } } : null }) },
    from: () => {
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

import { canProfile, getSessionProfile, requireAnyPermission, requirePermission, requireStaff, requireUser } from "./roles";

beforeEach(() => {
  state.sub = "u1";
  state.email = "a@b.c";
  state.appMeta = { tenant_id: "00000000-0000-4000-8000-000000000001" };
  state.profile = null;
  state.extraColumnsMissing = false;
  state.transientError = false;
  state.redirected = null;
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
  test("sin tenant_id, o si no es un uuid, no hay perfil (nunca se asume la ONG por defecto)", async () => {
    state.profile = prof({ role: "presidente" });
    state.appMeta = undefined;
    expect(await getSessionProfile()).toBeNull();
    state.appMeta = {};
    expect(await getSessionProfile()).toBeNull();
    state.appMeta = { tenant_id: "no-es-uuid" };
    expect(await getSessionProfile()).toBeNull();
    await expect(requirePermission("roles")).rejects.toThrow("REDIRECT:/acceso-denegado");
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
