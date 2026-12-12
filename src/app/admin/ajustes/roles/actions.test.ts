import { beforeEach, describe, expect, test, vi } from "vitest";

type Profile = { id: string; role: string; active: boolean; doctor_id: string | null; full_name: string | null; tenant_id: string };

// ONG de la sesión (profile.tenantId). A propósito no es DEFAULT_TENANT_ID: las acciones no deben usar esa.
const ONG_SESION = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTRA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
type Op = { table: string; op: string; payload?: unknown; filters: [string, unknown][] };

const h = vi.hoisted(() => ({
  actor: "p1",
  profiles: [] as unknown[],
  doctorRows: [] as { id: string }[], // fichas inactivas con el mismo nombre (candidatas a reutilizar)
  authUpdates: [] as { id: string; attrs: unknown }[],
  authUpdateError: null as null | { message: string },
  ops: [] as unknown[],
  insertDoctorError: null as null | { code: string; message: string },
  tenantUsersUpdateError: null as null | { code: string },
  dbIds: [] as string[],
}));

// users.ts (alias, tenant_users, invitación) se prueba en src/lib/identity/users.test.ts; acá se simula.
type CreateInput = {
  loginEmail: string;
  fullName: string;
  role: string;
  invite: boolean;
  password?: string;
  prepare?: () => Promise<{ doctorId: string | null; undo: () => Promise<void> } | null>;
};
const u = vi.hoisted(() => ({
  createCalls: [] as { tenantId: string; input: unknown }[],
  createResult: null as null | Record<string, unknown>,
  failAfterPrepare: false,
  changeCalls: [] as unknown[][],
  changeResult: { ok: true } as { ok: boolean; error?: string; reinvited?: boolean; inviteLink?: string },
  deleteCalls: [] as unknown[][],
  deleteResult: { ok: true } as { ok: boolean; error?: string },
  pending: new Set<string>(),
  dirCalls: [] as string[],
  directory: new Map<string, { loginEmail: string | null; lastSignInAt: string | null; invitePending: boolean }>(),
}));
vi.mock("@/lib/identity/users", () => ({
  createTenantUser: async (tenantId: string, input: CreateInput) => {
    u.createCalls.push({ tenantId, input });
    if (u.createResult) return u.createResult;
    const prep = input.prepare ? await input.prepare() : { doctorId: null, undo: async () => {} };
    if (!prep) return { ok: false, error: "error" };
    if (u.failAfterPrepare) {
      await prep.undo();
      return { ok: false, error: "error" };
    }
    return { ok: true, userId: "new1" };
  },
  changeLoginEmail: async (...a: unknown[]) => (u.changeCalls.push(a), u.changeResult),
  deleteTenantUser: async (...a: unknown[]) => (u.deleteCalls.push(a), u.deleteResult),
  hasPendingInvite: async (_t: string, id: string) => u.pending.has(id),
  // Auth y tenant_users: se registran como antes (authUpdates / ops de tenant_users) para conservar las aserciones.
  setTenantUserPassword: async (_t: string, id: string, password: string) => {
    h.authUpdates.push({ id, attrs: { password } });
    return h.authUpdateError ? { ok: false, error: "error" } : { ok: true };
  },
  setTenantUserAccess: async (t: string, id: string, active: boolean) => {
    h.authUpdates.push({ id, attrs: { ban_duration: active ? "none" : "876000h" } });
    h.ops.push({
      table: "tenant_users",
      op: "update",
      payload: { disabled_at: active ? null : new Date().toISOString() },
      filters: [["tenant_id", t], ["auth_user_id", id]],
    });
    return h.authUpdateError || h.tenantUsersUpdateError ? { ok: false, error: "error" } : { ok: true };
  },
  tenantUserDirectory: async (t: string) => (u.dirCalls.push(t), u.directory),
}));

vi.mock("server-only", () => ({}));
// Cupos: por defecto hay lugar; los tests de cupo lo hacen lanzar QuotaError (hard_block y tope alcanzado).
const quota = vi.hoisted(() => ({ block: false, calls: 0 }));
vi.mock("@/lib/usage/quotas", async (orig) => {
  const actual = await orig<typeof import("@/lib/usage/quotas")>();
  return {
    ...actual,
    assertQuota: async (_t: string, kind: "staff" | "members" | "storage") => {
      quota.calls++;
      if (quota.block) throw new actual.QuotaError(kind);
    },
  };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => ({ id: h.actor, role: "presidente", full_name: null, doctor_id: null, active: true, tenantId: ONG_SESION })),
}));
// Los datos de la ONG van por getTenantDb(tenantId de la sesión): no queda ningún cliente admin en las actions.
vi.mock("@/lib/tenant/db", () => ({
  getTenantDb: (tenantId: string) => {
    h.dbIds.push(tenantId);
    return {
      tenantId,
      mode: "filter",
    from: (table: string) => {
      const o: Op = { table, op: "select", filters: [] };
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (c: string, v: unknown) => {
        o.filters.push([c, v]);
        return b;
      };
      b.insert = (p: unknown) => {
        o.op = "insert";
        o.payload = p;
        return b;
      };
      b.update = (p: unknown) => {
        o.op = "update";
        o.payload = p;
        return b;
      };
      b.delete = () => {
        o.op = "delete";
        return b;
      };
      b.single = async () => {
        h.ops.push({ ...o });
        return h.insertDoctorError ? { data: null, error: h.insertDoctorError } : { data: { id: "newdoc" }, error: null };
      };
      b.maybeSingle = async () => ({ data: null, error: null });
      b.then = (res: (v: unknown) => unknown) => {
        if (o.op !== "select") {
          h.ops.push({ ...o });
          const error = table === "tenant_users" && o.op === "update" ? h.tenantUsersUpdateError : null;
          return Promise.resolve({ error }).then(res);
        }
        if (table === "doctors") return Promise.resolve({ data: h.doctorRows, error: null }).then(res);
        // como la base con service_role: devuelve todas las ONG salvo que la consulta filtre
        const rows = (h.profiles as Record<string, unknown>[]).filter((r) => o.filters.every(([c, v]) => r[c] === v));
        return Promise.resolve({ data: rows, error: null }).then(res);
      };
      return b;
    },
    };
  },
}));

import { createUser, deleteUser, listOrgUsers, setUserActive, setUserPassword, setUserRole, updateUserDetails } from "./actions";

const ops = (table: string, op: string) => (h.ops as Op[]).filter((x) => x.table === table && x.op === op);

beforeEach(() => {
  quota.block = false;
  quota.calls = 0;
  h.actor = "p1";
  h.profiles = [
    { id: "p1", role: "presidente", active: true, doctor_id: null, full_name: "Pres", tenant_id: ONG_SESION },
    { id: "m1", role: "medico", active: true, doctor_id: "d1", full_name: "Med Uno", tenant_id: ONG_SESION },
    { id: "a1", role: "administracion", active: true, doctor_id: null, full_name: "Adm", tenant_id: ONG_SESION },
    // usuario de otra ONG: service_role lo ve, pero las acciones de esta ONG no deben tocarlo
    { id: "x1", role: "tesoreria", active: true, doctor_id: "dx", full_name: "Otra", tenant_id: OTRA },
    { id: "xp", role: "presidente", active: true, doctor_id: null, full_name: "Pres Otra", tenant_id: OTRA },
  ] satisfies Profile[];
  h.doctorRows = [];
  h.authUpdates = [];
  h.authUpdateError = null;
  h.ops = [];
  h.dbIds = [];
  h.insertDoctorError = null;
  h.tenantUsersUpdateError = null;
  u.createCalls = [];
  u.createResult = null;
  u.failAfterPrepare = false;
  u.changeCalls = [];
  u.changeResult = { ok: true };
  u.deleteCalls = [];
  u.deleteResult = { ok: true };
  u.pending = new Set();
  u.dirCalls = [];
  u.directory = new Map();
});

const created = (i = 0) => u.createCalls[i] as { tenantId: string; input: CreateInput };

const PW = "unaclavelarga1";
const base = { email: "a@b.com", full_name: "Ana Gómez", password: PW };

describe("createUser", () => {
  test("email mal formado", async () => {
    expect(await createUser({ ...base, email: "x", role: "tesoreria" })).toEqual({ ok: false, error: "email_invalido" });
    expect(u.createCalls).toHaveLength(0);
  });
  test("no se crea con rol paciente", async () => {
    expect(await createUser({ ...base, role: "paciente" })).toEqual({ ok: false, error: "rol_invalido" });
  });
  test("un Médico necesita nombre (es el de su ficha)", async () => {
    expect(await createUser({ ...base, full_name: "  ", role: "medico" })).toEqual({ ok: false, error: "medico_requiere_nombre" });
    expect(u.createCalls).toHaveLength(0);
  });
  test("por defecto invita: no pide contraseña y la ONG sale del perfil de la sesión", async () => {
    expect(await createUser({ email: " Ana@Club.com ", full_name: " Ana ", role: "tesoreria" })).toEqual({ ok: true, invited: true });
    expect(created()).toEqual({
      tenantId: ONG_SESION,
      input: expect.objectContaining({ loginEmail: "ana@club.com", fullName: "Ana", role: "tesoreria", invite: true, password: undefined }),
    });
  });
  test("con invitación, la contraseña que venga se ignora", async () => {
    await createUser({ ...base, role: "tesoreria" });
    expect(created().input).toMatchObject({ invite: true, password: undefined });
  });
  test("si el mail no salió, devuelve el enlace para copiarlo", async () => {
    u.createResult = { ok: true, userId: "new1", inviteLink: "https://x/invitacion/abc" };
    expect(await createUser({ ...base, role: "tesoreria" })).toEqual({ ok: true, invited: true, inviteLink: "https://x/invitacion/abc" });
  });
  test("sin invitación: exige una contraseña válida y la usa", async () => {
    expect(await createUser({ ...base, invite: false, password: undefined, role: "tesoreria" })).toEqual({ ok: false, error: "password_corta" });
    expect(await createUser({ ...base, invite: false, password: "corta", role: "tesoreria" })).toEqual({ ok: false, error: "password_corta" });
    expect(await createUser({ ...base, invite: false, password: "a".repeat(80), role: "tesoreria" })).toEqual({ ok: false, error: "password_larga" });
    expect(u.createCalls).toHaveLength(0);
    expect(await createUser({ ...base, invite: false, role: "tesoreria" })).toEqual({ ok: true, invited: false });
    expect(created().input).toMatchObject({ invite: false, password: PW });
  });
  test("email ya registrado en la ONG", async () => {
    u.createResult = { ok: false, error: "ya_existe" };
    expect(await createUser({ ...base, role: "tesoreria" })).toEqual({ ok: false, error: "ya_existe" });
  });
  test("rol común: sin ficha de médico", async () => {
    await createUser({ ...base, role: "tesoreria" });
    expect(created().input.prepare).toBeUndefined();
    expect(ops("doctors", "insert")).toHaveLength(0);
  });
  test("rol Médico: crea su ficha profesional en la ONG y se la pasa a la cuenta", async () => {
    const r = await createUser({ ...base, role: "medico", doctor: { matricula: " MN 123 ", especialidad: "Endocannabinología", refeps: "" } });
    expect(r).toEqual({ ok: true, invited: true });
    expect(ops("doctors", "insert")[0].payload).toMatchObject({
      full_name: "Ana Gómez",
      matricula: "MN 123",
      refeps: null,
      especialidad: "Endocannabinología",
      active: true,
      tenant_id: ONG_SESION,
    });
  });
  test("rol Médico: una ficha inactiva ya vinculada a otra cuenta de la ONG no se reutiliza", async () => {
    h.doctorRows = [{ id: "d1" }]; // d1 es la ficha de m1
    await createUser({ ...base, role: "medico" });
    expect(ops("doctors", "insert")).toHaveLength(1);
    expect(ops("doctors", "update")).toHaveLength(0);
  });
  test("si no se puede crear la ficha, no queda la cuenta", async () => {
    h.insertDoctorError = { code: "XX", message: "boom" };
    expect(await createUser({ ...base, role: "medico" })).toEqual({ ok: false, error: "error" });
  });
  test("si falla después de crear la ficha, la ficha nueva se borra", async () => {
    u.failAfterPrepare = true;
    expect(await createUser({ ...base, role: "medico" })).toEqual({ ok: false, error: "error" });
    expect(ops("doctors", "delete")).toHaveLength(1);
    expect(ops("doctors", "delete")[0].filters).toContainEqual(["tenant_id", ONG_SESION]);
  });
  test("si falla después de reutilizar una ficha inactiva, vuelve a quedar inactiva", async () => {
    h.doctorRows = [{ id: "viejo" }];
    u.failAfterPrepare = true;
    await createUser({ ...base, role: "medico" });
    expect(ops("doctors", "delete")).toHaveLength(0);
    expect(ops("doctors", "update").map((x) => x.payload)).toEqual([{ active: true, email: "a@b.com" }, { active: false }]);
  });
});

describe("setUserRole", () => {
  test("no puede cambiar su propio rol", async () => {
    expect(await setUserRole("p1", "tesoreria")).toEqual({ ok: false, error: "propio_rol" });
    expect(ops("profiles", "update")).toHaveLength(0);
  });
  test("pasar a Médico crea su ficha con el nombre de la cuenta", async () => {
    expect(await setUserRole("a1", "medico")).toEqual({ ok: true });
    expect(ops("doctors", "insert")[0].payload).toMatchObject({ full_name: "Adm", active: true });
    expect(ops("profiles", "update")[0].payload).toMatchObject({ role: "medico", doctor_id: "newdoc" });
  });
  test("pasar a Médico reutiliza una ficha inactiva suya en vez de duplicarla", async () => {
    h.doctorRows = [{ id: "viejo" }];
    expect(await setUserRole("a1", "medico")).toEqual({ ok: true });
    expect(ops("doctors", "insert")).toHaveLength(0);
    expect(ops("profiles", "update")[0].payload).toMatchObject({ role: "medico", doctor_id: "viejo" });
    expect(ops("doctors", "update").some((x) => (x.payload as { active?: boolean }).active === true)).toBe(true);
  });
  test("una ficha ya vinculada a otra cuenta no se reutiliza", async () => {
    h.doctorRows = [{ id: "d1" }]; // d1 es la ficha de m1
    await setUserRole("a1", "medico");
    expect(ops("doctors", "insert")).toHaveLength(1);
  });
  test("dejar de ser Médico desvincula y desactiva la ficha", async () => {
    expect(await setUserRole("m1", "tesoreria")).toEqual({ ok: true });
    expect(ops("profiles", "update")[0].payload).toMatchObject({ role: "tesoreria", doctor_id: null });
    expect(ops("doctors", "update")[0].payload).toEqual({ active: false });
  });
  test("pasar a Médico sin nombre en la cuenta se rechaza", async () => {
    h.profiles = [
      { id: "p1", role: "presidente", active: true, doctor_id: null, full_name: "Pres", tenant_id: ONG_SESION },
      { id: "a2", role: "administracion", active: true, doctor_id: null, full_name: null, tenant_id: ONG_SESION },
    ];
    expect(await setUserRole("a2", "medico")).toEqual({ ok: false, error: "medico_requiere_nombre" });
  });
});

describe("cupo de usuarios al reactivar o promover", () => {
  const setProfile = (id: string, patch: Record<string, unknown>) => {
    h.profiles = (h.profiles as Profile[]).map((p) => (p.id === id ? { ...p, ...patch } : p));
  };
  test("setUserActive: reactivar staff inactivo sin cupo -> cupo_staff y no actualiza", async () => {
    setProfile("a1", { active: false });
    quota.block = true;
    expect(await setUserActive("a1", true)).toEqual({ ok: false, error: "cupo_staff" });
    expect(ops("profiles", "update")).toHaveLength(0);
    expect(h.authUpdates).toHaveLength(0);
  });
  test("setUserActive: un usuario ya activo o un paciente inactivo no chequea el cupo", async () => {
    quota.block = true;
    expect(await setUserActive("a1", true)).toEqual({ ok: true }); // ya activo
    setProfile("a1", { role: "paciente", active: false });
    await setUserActive("a1", true); // paciente: no cuenta como staff
    expect(quota.calls).toBe(0);
  });
  test("setUserRole: paciente activo a staff sin cupo -> cupo_staff y no actualiza", async () => {
    setProfile("a1", { role: "paciente" });
    quota.block = true;
    expect(await setUserRole("a1", "tesoreria")).toEqual({ ok: false, error: "cupo_staff" });
    expect(ops("profiles", "update")).toHaveLength(0);
  });
  test("setUserRole: un cambio entre roles de staff no chequea el cupo", async () => {
    quota.block = true;
    expect(await setUserRole("a1", "tesoreria")).toEqual({ ok: true });
    expect(quota.calls).toBe(0);
  });
});

describe("setUserActive", () => {
  test("desactivar bloquea el ingreso y desactiva la ficha del médico", async () => {
    expect(await setUserActive("m1", false)).toEqual({ ok: true });
    expect(ops("profiles", "update")[0].payload).toMatchObject({ active: false });
    expect(h.authUpdates[0]).toMatchObject({ id: "m1", attrs: { ban_duration: "876000h" } });
    expect(ops("doctors", "update")[0].payload).toEqual({ active: false });
  });
  test("desactivar marca tenant_users.disabled_at (de esa ONG); reactivar lo limpia", async () => {
    await setUserActive("a1", false);
    const [off] = ops("tenant_users", "update");
    expect(off.payload).toEqual({ disabled_at: expect.any(String) });
    expect(off.filters).toEqual(expect.arrayContaining([["tenant_id", ONG_SESION], ["auth_user_id", "a1"]]));
    h.ops = [];
    await setUserActive("a1", true);
    expect(ops("tenant_users", "update")[0].payload).toEqual({ disabled_at: null });
  });
  test("reactivar levanta el bloqueo y reactiva la ficha", async () => {
    await setUserActive("m1", true);
    expect(h.authUpdates[0]).toMatchObject({ attrs: { ban_duration: "none" } });
    expect(ops("doctors", "update")[0].payload).toEqual({ active: true });
  });
  test("un usuario sin ficha no toca doctores", async () => {
    await setUserActive("a1", false);
    expect(ops("doctors", "update")).toHaveLength(0);
  });
  test("no puede desactivarse a sí mismo", async () => {
    expect(await setUserActive("p1", false)).toEqual({ ok: false, error: "propio_rol" });
  });
  test("setUserActive con fallo de Auth deja profiles como estaba y devuelve error (la UI avisa y se reintenta)", async () => {
    h.authUpdateError = { message: "boom" };
    expect(await setUserActive("a1", false)).toEqual({ ok: false, error: "error" });
    const ups = ops("profiles", "update");
    expect(ups.map((o) => (o.payload as { active: boolean }).active)).toEqual([false, true]); // cambió y se revirtió al valor previo
    expect(ops("doctors", "update")).toHaveLength(0); // la ficha no se toca si el bloqueo no salió
  });
  test("ban aplicado pero disabled_at falla: se reintenta dejar Auth y tenant_users como estaban", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    h.tenantUsersUpdateError = { code: "XX000" };
    expect(await setUserActive("a1", false)).toEqual({ ok: false, error: "error" });
    // 1ª: el intento (ban); 2ª: el deshacer hacia el valor previo (activo => sin ban)
    expect(h.authUpdates.map((u) => (u.attrs as { ban_duration: string }).ban_duration)).toEqual(["876000h", "none"]);
    expect(ops("profiles", "update").map((o) => (o.payload as { active: boolean }).active)).toEqual([false, true]);
    err.mockRestore();
  });
  test("reactivar con fallo de Auth revierte a inactivo", async () => {
    h.profiles = (h.profiles as Profile[]).map((p) => (p.id === "a1" ? { ...p, active: false } : p));
    h.authUpdateError = { message: "boom" };
    expect(await setUserActive("a1", true)).toEqual({ ok: false, error: "error" });
    expect(ops("profiles", "update").map((o) => (o.payload as { active: boolean }).active)).toEqual([true, false]);
  });
  test("si falla tenant_users.disabled_at, devuelve error", async () => {
    h.tenantUsersUpdateError = { code: "XX000" };
    expect(await setUserActive("a1", false)).toEqual({ ok: false, error: "error" });
  });
});

describe("updateUserDetails / setUserPassword / deleteUser", () => {
  test("cambia el email de ingreso (login_email) y el nombre; no toca el email de Auth (el alias)", async () => {
    expect(await updateUserDetails("m1", { full_name: " Nuevo ", email: "NUEVO@x.com" })).toEqual({ ok: true });
    expect(u.changeCalls).toEqual([[ONG_SESION, "m1", "nuevo@x.com"]]);
    expect(h.authUpdates).toHaveLength(0);
    expect(ops("profiles", "update")[0].payload).toMatchObject({ full_name: "Nuevo" });
    expect(ops("doctors", "update")[0].payload).toMatchObject({ full_name: "Nuevo", email: "nuevo@x.com" });
  });
  test("si tenía invitación pendiente, avisa que se reenvió (y el enlace si el mail no salió)", async () => {
    u.changeResult = { ok: true, reinvited: true, inviteLink: "https://x/invitacion/nuevo" };
    expect(await updateUserDetails("a1", { full_name: "N", email: "n@x.com" })).toEqual({
      ok: true,
      reinvited: true,
      inviteLink: "https://x/invitacion/nuevo",
    });
  });
  test("email inválido o repetido en la ONG", async () => {
    expect(await updateUserDetails("a1", { full_name: "N", email: "mal" })).toEqual({ ok: false, error: "email_invalido" });
    expect(u.changeCalls).toHaveLength(0);
    u.changeResult = { ok: false, error: "ya_existe" };
    expect(await updateUserDetails("a1", { full_name: "N", email: "otro@x.com" })).toEqual({ ok: false, error: "ya_existe" });
    expect(ops("profiles", "update")).toHaveLength(0);
  });
  test("usuario inexistente", async () => {
    expect(await updateUserDetails("zz", { full_name: "N", email: "n@x.com" })).toEqual({ ok: false, error: "no_encontrado" });
    expect(await setUserPassword("zz", PW)).toEqual({ ok: false, error: "no_encontrado" });
  });
  test("contraseña nueva: valida y la fija", async () => {
    expect(await setUserPassword("a1", "corta")).toEqual({ ok: false, error: "password_corta" });
    expect(await setUserPassword("a1", PW)).toEqual({ ok: true });
    expect(h.authUpdates[0]).toMatchObject({ id: "a1", attrs: { password: PW } });
  });
  test("con una invitación pendiente no se fija contraseña (la elige la persona desde el enlace)", async () => {
    u.pending.add("a1");
    expect(await setUserPassword("a1", PW)).toEqual({ ok: false, error: "invitacion_pendiente" });
    expect(h.authUpdates).toHaveLength(0);
  });
  test("eliminar: no a uno mismo ni al último Presidente", async () => {
    expect(await deleteUser("p1")).toEqual({ ok: false, error: "propio_rol" });
    h.actor = "a1";
    expect(await deleteUser("p1")).toEqual({ ok: false, error: "ultimo_presidente" });
    expect(u.deleteCalls).toHaveLength(0);
  });
  test("eliminar a un médico borra su ficha de verdad", async () => {
    expect(await deleteUser("m1")).toEqual({ ok: true });
    expect(u.deleteCalls).toEqual([[ONG_SESION, "m1"]]);
    expect(ops("doctors", "delete")).toHaveLength(1);
    expect(ops("doctors", "delete")[0].filters).toContainEqual(["tenant_id", ONG_SESION]);
    expect(ops("doctors", "update")).toHaveLength(0);
  });
  test("con historial en el sistema no se puede borrar", async () => {
    u.deleteResult = { ok: false, error: "tiene_historial" };
    expect(await deleteUser("a1")).toEqual({ ok: false, error: "tiene_historial" });
    expect(ops("doctors", "update")).toHaveLength(0);
  });
});

describe("usuarios de otra ONG", () => {
  test("la lista solo trae perfiles de la ONG", async () => {
    const ids = (await listOrgUsers()).map((x) => x.id);
    expect(ids.sort()).toEqual(["a1", "m1", "p1"]);
    expect(u.dirCalls).toEqual([ONG_SESION]);
  });
  test("muestra el email de ingreso real, el último ingreso y si la invitación está pendiente", async () => {
    u.directory = new Map([
      ["p1", { loginEmail: "pres@club.com", lastSignInAt: "2026-12-01T10:00:00Z", invitePending: false }],
      ["a1", { loginEmail: "adm@club.com", lastSignInAt: null, invitePending: true }],
    ]);
    const list = await listOrgUsers();
    expect(list.find((x) => x.id === "p1")).toMatchObject({ email: "pres@club.com", last_sign_in_at: "2026-12-01T10:00:00Z", invite_pending: false });
    expect(list.find((x) => x.id === "a1")).toMatchObject({ email: "adm@club.com", invite_pending: true });
    // sin fila en tenant_users: sin email (nunca el alias)
    expect(list.find((x) => x.id === "m1")).toMatchObject({ email: null, last_sign_in_at: null, invite_pending: false });
    expect(JSON.stringify(list)).not.toContain("miong.invalid");
  });
  test("no se pueden editar, ni cambiar la contraseña, ni borrar, ni bloquear", async () => {
    expect(await updateUserDetails("x1", { full_name: "N", email: "n@x.com" })).toEqual({ ok: false, error: "no_encontrado" });
    expect(await setUserPassword("x1", PW)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await deleteUser("x1")).toEqual({ ok: false, error: "no_encontrado" });
    expect(await setUserActive("x1", false)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await setUserRole("x1", "administracion")).toEqual({ ok: false, error: "no_encontrado" });
    expect(h.authUpdates).toHaveLength(0);
    expect(u.deleteCalls).toHaveLength(0);
    expect(u.changeCalls).toHaveLength(0);
    expect(ops("profiles", "update")).toHaveLength(0);
    expect(ops("doctors", "update")).toHaveLength(0);
  });
  test("el último Presidente se cuenta solo dentro de la ONG", async () => {
    h.actor = "a1";
    // xp es Presidente de otra ONG: no salva a p1 de ser el último de esta
    expect(await setUserActive("p1", false)).toEqual({ ok: false, error: "ultimo_presidente" });
  });
  test("las escrituras sobre profiles filtran también por la ONG", async () => {
    await setUserActive("a1", false);
    await setUserRole("a1", "tesoreria");
    await updateUserDetails("a1", { full_name: "N", email: "n@x.com" });
    for (const op of ops("profiles", "update")) expect(op.filters).toContainEqual(["tenant_id", ONG_SESION]);
  });
});
