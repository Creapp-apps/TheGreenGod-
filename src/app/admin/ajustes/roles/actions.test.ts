import { beforeEach, describe, expect, test, vi } from "vitest";

const h = vi.hoisted(() => ({
  actor: "p1",
  profiles: [] as { id: string; role: string; active: boolean; doctor_id: string | null; full_name: string | null }[],
  invite: { error: null as null | { message: string }, id: "new1" },
  invited: [] as unknown[],
  upserts: [] as unknown[],
  updateError: null as null | { message: string },
  deleteError: null as null | { message: string },
  upsertError: null as null | { code: string; message: string },
  deleted: [] as string[],
  updates: [] as { table: string; payload: unknown; id: unknown }[],
  banned: [] as unknown[],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => ({ id: h.actor, role: "presidente", full_name: null, doctor_id: null, active: true })),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: {
      admin: {
        createUser: async (attrs: unknown) => {
          h.invited.push(attrs);
          return h.invite.error ? { data: null, error: h.invite.error } : { data: { user: { id: h.invite.id } }, error: null };
        },
        updateUserById: async (id: string, attrs: unknown) => {
          h.banned.push({ id, attrs });
          return { error: h.updateError };
        },
        deleteUser: async (id: string) => {
          h.deleted.push(id);
          return { error: h.deleteError };
        },
        listUsers: async () => ({ data: { users: [] }, error: null }),
      },
    },
    from: (table: string) => {
      let filterCol = "";
      let filterVal: unknown;
      let mode = "select";
      let payload: unknown;
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (c: string, v: unknown) => {
        filterCol = c;
        filterVal = v;
        return b;
      };
      b.upsert = async (p: unknown) => {
        h.upserts.push(p);
        return { error: h.upsertError };
      };
      b.update = (p: unknown) => {
        mode = "update";
        payload = p;
        return b;
      };
      b.maybeSingle = async () => ({ data: h.profiles.find((x) => (x as Record<string, unknown>)[filterCol] === filterVal) ?? null, error: null });
      b.then = (res: (v: unknown) => unknown) => {
        if (mode === "update") {
          h.updates.push({ table, payload, id: filterVal });
          return Promise.resolve({ error: null }).then(res);
        }
        return Promise.resolve({ data: h.profiles, error: null }).then(res);
      };
      return b;
    },
  }),
}));

import { createUser, deleteUser, setUserActive, setUserPassword, setUserRole, updateUserDetails } from "./actions";

beforeEach(() => {
  h.actor = "p1";
  h.profiles = [
    { id: "p1", role: "presidente", active: true, doctor_id: null, full_name: "Pres" },
    { id: "m1", role: "medico", active: true, doctor_id: "d1", full_name: "Med" },
    { id: "a1", role: "administracion", active: true, doctor_id: null, full_name: "Adm" },
  ];
  h.invite = { error: null, id: "new1" };
  h.invited = [];
  h.upserts = [];
  h.upsertError = null;
  h.updateError = null;
  h.deleteError = null;
  h.deleted = [];
  h.updates = [];
  h.banned = [];
});

const PW = "unaclavelarga1";
const base = { email: "a@b.com", full_name: "A", password: PW };

describe("createUser", () => {
  test("email mal formado", async () => {
    expect(await createUser({ ...base, email: "x", role: "tesoreria" })).toEqual({ ok: false, error: "email_invalido" });
    expect(h.invited).toHaveLength(0);
  });
  test("contraseña corta o demasiado larga", async () => {
    expect(await createUser({ ...base, password: "corta", role: "tesoreria" })).toEqual({ ok: false, error: "password_corta" });
    expect(await createUser({ ...base, password: "a".repeat(80), role: "tesoreria" })).toEqual({ ok: false, error: "password_larga" });
    expect(h.invited).toHaveLength(0);
  });
  test("médico sin ficha / con ficha ocupada", async () => {
    expect(await createUser({ ...base, role: "medico" })).toEqual({ ok: false, error: "medico_requiere_ficha" });
    expect(await createUser({ ...base, role: "medico", doctor_id: "d1" })).toEqual({ ok: false, error: "ficha_ocupada" });
    expect(h.invited).toHaveLength(0);
  });
  test("no se crea con rol paciente", async () => {
    expect(await createUser({ ...base, role: "paciente" })).toEqual({ ok: false, error: "rol_invalido" });
  });
  test("email ya registrado", async () => {
    h.invite.error = { message: "A user with this email address has already been registered" };
    expect(await createUser({ ...base, role: "tesoreria" })).toEqual({ ok: false, error: "ya_existe" });
    expect(h.upserts).toHaveLength(0);
  });
  test("caso feliz: crea con email confirmado y deja el rol en el perfil", async () => {
    const r = await createUser({ email: " Ana@Club.com ", full_name: "Ana", password: PW, role: "medico", doctor_id: "d9" });
    expect(r).toEqual({ ok: true });
    expect(h.invited[0]).toMatchObject({ email: "ana@club.com", password: PW, email_confirm: true });
    expect(h.upserts[0]).toMatchObject({ id: "new1", role: "medico", doctor_id: "d9", active: true, full_name: "Ana" });
  });
  test("falla al fijar el rol: error claro y se deshace el usuario creado", async () => {
    h.upsertError = { code: "23505", message: "duplicate key" };
    expect(await createUser({ ...base, role: "medico", doctor_id: "d9" })).toEqual({ ok: false, error: "ficha_ocupada" });
    expect(h.deleted).toEqual(["new1"]);
  });
});

describe("updateUserDetails / setUserPassword / deleteUser", () => {
  test("cambia email y nombre de cualquier usuario", async () => {
    expect(await updateUserDetails("a1", { full_name: " Nuevo ", email: "NUEVO@x.com" })).toEqual({ ok: true });
    expect(h.banned[0]).toMatchObject({ id: "a1", attrs: { email: "nuevo@x.com", email_confirm: true } });
    expect(h.updates[0].payload).toMatchObject({ full_name: "Nuevo" });
  });
  test("email inválido o repetido", async () => {
    expect(await updateUserDetails("a1", { full_name: "N", email: "mal" })).toEqual({ ok: false, error: "email_invalido" });
    h.updateError = { message: "Email address already registered" };
    expect(await updateUserDetails("a1", { full_name: "N", email: "otro@x.com" })).toEqual({ ok: false, error: "ya_existe" });
  });
  test("usuario inexistente", async () => {
    expect(await updateUserDetails("zz", { full_name: "N", email: "n@x.com" })).toEqual({ ok: false, error: "no_encontrado" });
    expect(await setUserPassword("zz", PW)).toEqual({ ok: false, error: "no_encontrado" });
  });
  test("contraseña nueva: valida y la fija", async () => {
    expect(await setUserPassword("a1", "corta")).toEqual({ ok: false, error: "password_corta" });
    expect(await setUserPassword("a1", PW)).toEqual({ ok: true });
    expect(h.banned[0]).toMatchObject({ id: "a1", attrs: { password: PW } });
  });
  test("eliminar: no a uno mismo ni al último Presidente", async () => {
    expect(await deleteUser("p1")).toEqual({ ok: false, error: "propio_rol" });
    h.actor = "a1"; // otro actor intentando borrar al único Presidente
    expect(await deleteUser("p1")).toEqual({ ok: false, error: "ultimo_presidente" });
    expect(h.deleted).toHaveLength(0);
  });
  test("eliminar a un usuario sin historial", async () => {
    expect(await deleteUser("a1")).toEqual({ ok: true });
    expect(h.deleted).toEqual(["a1"]);
  });
  test("con historial en el sistema no se puede borrar", async () => {
    h.deleteError = { message: "Database error deleting user" };
    expect(await deleteUser("a1")).toEqual({ ok: false, error: "tiene_historial" });
  });
});

describe("setUserRole / setUserActive", () => {
  test("no puede cambiar su propio rol", async () => {
    expect(await setUserRole("p1", "tesoreria")).toEqual({ ok: false, error: "propio_rol" });
    expect(h.updates).toHaveLength(0);
  });
  test("al pasar a un rol que no es médico se desvincula la ficha", async () => {
    expect(await setUserRole("m1", "tesoreria")).toEqual({ ok: true });
    expect(h.updates[0].payload).toMatchObject({ role: "tesoreria", doctor_id: null });
  });
  test("médico exige ficha libre", async () => {
    expect(await setUserRole("a1", "medico")).toEqual({ ok: false, error: "medico_requiere_ficha" });
    expect(await setUserRole("a1", "medico", "d1")).toEqual({ ok: false, error: "ficha_ocupada" });
  });
  test("desactivar bloquea también el inicio de sesión", async () => {
    expect(await setUserActive("a1", false)).toEqual({ ok: true });
    expect(h.updates[0].payload).toMatchObject({ active: false });
    expect(h.banned[0]).toMatchObject({ id: "a1", attrs: { ban_duration: "876000h" } });
  });
  test("reactivar levanta el bloqueo", async () => {
    await setUserActive("a1", true);
    expect(h.banned[0]).toMatchObject({ attrs: { ban_duration: "none" } });
  });
  test("no puede desactivarse a sí mismo", async () => {
    expect(await setUserActive("p1", false)).toEqual({ ok: false, error: "propio_rol" });
  });
});
