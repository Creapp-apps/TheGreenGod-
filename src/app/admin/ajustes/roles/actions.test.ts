import { beforeEach, describe, expect, test, vi } from "vitest";

const h = vi.hoisted(() => ({
  actor: "p1",
  profiles: [] as { id: string; role: string; active: boolean; doctor_id: string | null; full_name: string | null }[],
  invite: { error: null as null | { message: string }, id: "new1" },
  invited: [] as unknown[],
  upserts: [] as unknown[],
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
vi.mock("@/lib/meta/config", () => ({ SITE_URL: "https://club.test" }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: {
      admin: {
        inviteUserByEmail: async (email: string, opts: unknown) => {
          h.invited.push({ email, opts });
          return h.invite.error ? { data: null, error: h.invite.error } : { data: { user: { id: h.invite.id } }, error: null };
        },
        updateUserById: async (id: string, attrs: unknown) => {
          h.banned.push({ id, attrs });
          return { error: null };
        },
        deleteUser: async (id: string) => {
          h.deleted.push(id);
          return { error: null };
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

import { inviteUser, setUserActive, setUserRole } from "./actions";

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
  h.deleted = [];
  h.updates = [];
  h.banned = [];
});

describe("inviteUser", () => {
  test("email mal formado", async () => {
    expect(await inviteUser({ email: "x", full_name: "A", role: "tesoreria" })).toEqual({ ok: false, error: "email_invalido" });
    expect(h.invited).toHaveLength(0);
  });
  test("médico sin ficha", async () => {
    expect(await inviteUser({ email: "a@b.com", full_name: "A", role: "medico" })).toEqual({ ok: false, error: "medico_requiere_ficha" });
  });
  test("ficha ya vinculada a otra cuenta", async () => {
    expect(await inviteUser({ email: "a@b.com", full_name: "A", role: "medico", doctor_id: "d1" })).toEqual({ ok: false, error: "ficha_ocupada" });
    expect(h.invited).toHaveLength(0);
  });
  test("no se invita con rol paciente", async () => {
    expect(await inviteUser({ email: "a@b.com", full_name: "A", role: "paciente" })).toEqual({ ok: false, error: "rol_invalido" });
  });
  test("email ya registrado", async () => {
    h.invite.error = { message: "A user with this email address has already been registered" };
    expect(await inviteUser({ email: "a@b.com", full_name: "A", role: "tesoreria" })).toEqual({ ok: false, error: "ya_existe" });
    expect(h.upserts).toHaveLength(0);
  });
  test("caso feliz: invita y deja el rol en el perfil", async () => {
    const r = await inviteUser({ email: " Ana@Club.com ", full_name: "Ana", role: "medico", doctor_id: "d9" });
    expect(r).toEqual({ ok: true });
    expect(h.invited[0]).toMatchObject({ email: "ana@club.com" });
    expect(h.upserts[0]).toMatchObject({ id: "new1", role: "medico", doctor_id: "d9", active: true, full_name: "Ana" });
  });
});

describe("inviteUser: falla al fijar el rol", () => {
  test("carrera en la ficha: error claro y se deshace el usuario creado", async () => {
    h.upsertError = { code: "23505", message: "duplicate key" };
    expect(await inviteUser({ email: "a@b.com", full_name: "A", role: "medico", doctor_id: "d9" })).toEqual({
      ok: false,
      error: "ficha_ocupada",
    });
    expect(h.deleted).toEqual(["new1"]);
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
