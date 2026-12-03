import { beforeEach, describe, expect, test, vi } from "vitest";

type Profile = { id: string; role: string; active: boolean; doctor_id: string | null; full_name: string | null; tenant_id: string };

const TGG = "00000000-0000-4000-8000-000000000001";
const OTRA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
type Op = { table: string; op: string; payload?: unknown; filters: [string, unknown][] };

const h = vi.hoisted(() => ({
  actor: "p1",
  profiles: [] as unknown[],
  doctorRows: [] as { id: string }[], // fichas inactivas con el mismo nombre (candidatas a reutilizar)
  authCreate: { error: null as null | { message: string }, id: "new1" },
  created: [] as unknown[],
  authUpdates: [] as { id: string; attrs: unknown }[],
  authDeleted: [] as string[],
  authDeleteError: null as null | { message: string },
  authUpdateError: null as null | { message: string },
  ops: [] as unknown[],
  upsertError: null as null | { code: string; message: string },
  insertDoctorError: null as null | { code: string; message: string },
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
          h.created.push(attrs);
          return h.authCreate.error ? { data: null, error: h.authCreate.error } : { data: { user: { id: h.authCreate.id } }, error: null };
        },
        updateUserById: async (id: string, attrs: unknown) => {
          h.authUpdates.push({ id, attrs });
          return { error: h.authUpdateError };
        },
        deleteUser: async (id: string) => {
          h.authDeleted.push(id);
          return { error: h.authDeleteError };
        },
        listUsers: async () => ({ data: { users: [] }, error: null }),
      },
    },
    from: (table: string) => {
      const o: Op = { table, op: "select", filters: [] };
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (c: string, v: unknown) => {
        o.filters.push([c, v]);
        return b;
      };
      b.upsert = async (p: unknown) => {
        h.ops.push({ ...o, op: "upsert", payload: p });
        return { error: h.upsertError };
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
          return Promise.resolve({ error: null }).then(res);
        }
        if (table === "doctors") return Promise.resolve({ data: h.doctorRows, error: null }).then(res);
        // como la base con service_role: devuelve todas las ONG salvo que la consulta filtre
        const rows = (h.profiles as Record<string, unknown>[]).filter((r) => o.filters.every(([c, v]) => r[c] === v));
        return Promise.resolve({ data: rows, error: null }).then(res);
      };
      return b;
    },
  }),
}));

import { createUser, deleteUser, setUserActive, setUserPassword, setUserRole, updateUserDetails } from "./actions";

const ops = (table: string, op: string) => (h.ops as Op[]).filter((x) => x.table === table && x.op === op);

beforeEach(() => {
  h.actor = "p1";
  h.profiles = [
    { id: "p1", role: "presidente", active: true, doctor_id: null, full_name: "Pres", tenant_id: TGG },
    { id: "m1", role: "medico", active: true, doctor_id: "d1", full_name: "Med Uno", tenant_id: TGG },
    { id: "a1", role: "administracion", active: true, doctor_id: null, full_name: "Adm", tenant_id: TGG },
    // usuario de otra ONG: service_role lo ve, pero las acciones de esta ONG no deben tocarlo
    { id: "x1", role: "tesoreria", active: true, doctor_id: "dx", full_name: "Otra", tenant_id: OTRA },
    { id: "xp", role: "presidente", active: true, doctor_id: null, full_name: "Pres Otra", tenant_id: OTRA },
  ] satisfies Profile[];
  h.doctorRows = [];
  h.authCreate = { error: null, id: "new1" };
  h.created = [];
  h.authUpdates = [];
  h.authDeleted = [];
  h.authDeleteError = null;
  h.authUpdateError = null;
  h.ops = [];
  h.upsertError = null;
  h.insertDoctorError = null;
});

const PW = "unaclavelarga1";
const base = { email: "a@b.com", full_name: "Ana Gómez", password: PW };

describe("createUser", () => {
  test("email mal formado", async () => {
    expect(await createUser({ ...base, email: "x", role: "tesoreria" })).toEqual({ ok: false, error: "email_invalido" });
    expect(h.created).toHaveLength(0);
  });
  test("contraseña corta o demasiado larga", async () => {
    expect(await createUser({ ...base, password: "corta", role: "tesoreria" })).toEqual({ ok: false, error: "password_corta" });
    expect(await createUser({ ...base, password: "a".repeat(80), role: "tesoreria" })).toEqual({ ok: false, error: "password_larga" });
    expect(h.created).toHaveLength(0);
  });
  test("no se crea con rol paciente", async () => {
    expect(await createUser({ ...base, role: "paciente" })).toEqual({ ok: false, error: "rol_invalido" });
  });
  test("un Médico necesita nombre (es el de su ficha)", async () => {
    expect(await createUser({ ...base, full_name: "  ", role: "medico" })).toEqual({ ok: false, error: "medico_requiere_nombre" });
    expect(h.created).toHaveLength(0);
  });
  test("email ya registrado", async () => {
    h.authCreate.error = { message: "A user with this email address has already been registered" };
    expect(await createUser({ ...base, role: "tesoreria" })).toEqual({ ok: false, error: "ya_existe" });
    expect(ops("profiles", "upsert")).toHaveLength(0);
  });
  test("rol común: crea con email confirmado, sin ficha de médico", async () => {
    expect(await createUser({ email: " Ana@Club.com ", full_name: "Ana", password: PW, role: "tesoreria" })).toEqual({ ok: true });
    expect(h.created[0]).toMatchObject({ email: "ana@club.com", password: PW, email_confirm: true });
    expect(ops("profiles", "upsert")[0].payload).toMatchObject({ id: "new1", role: "tesoreria", doctor_id: null, active: true });
    expect(ops("doctors", "insert")).toHaveLength(0);
  });
  test("rol Médico: crea también su ficha profesional y la vincula", async () => {
    const r = await createUser({ ...base, role: "medico", doctor: { matricula: " MN 123 ", especialidad: "Endocannabinología", refeps: "" } });
    expect(r).toEqual({ ok: true });
    expect(ops("doctors", "insert")[0].payload).toMatchObject({
      full_name: "Ana Gómez",
      matricula: "MN 123",
      refeps: null,
      especialidad: "Endocannabinología",
      active: true,
    });
    expect(ops("profiles", "upsert")[0].payload).toMatchObject({ id: "new1", role: "medico", doctor_id: "newdoc" });
  });
  test("la cuenta nace con app_metadata.tenant_id de la ONG (nunca en user_metadata)", async () => {
    expect(await createUser({ ...base, role: "tesoreria" })).toEqual({ ok: true });
    expect(h.created[0]).toMatchObject({ app_metadata: { tenant_id: TGG } });
    expect((h.created[0] as { user_metadata: Record<string, unknown> }).user_metadata).not.toHaveProperty("tenant_id");
  });
  test("el upsert del rol va a la misma ONG (converge con el perfil que crea el trigger)", async () => {
    await createUser({ ...base, role: "tesoreria" });
    expect(ops("profiles", "upsert")[0].payload).toMatchObject({ id: "new1", role: "tesoreria", tenant_id: TGG });
  });
  test("la ficha del Médico nace en la ONG", async () => {
    await createUser({ ...base, role: "medico" });
    expect(ops("doctors", "insert")[0].payload).toMatchObject({ tenant_id: TGG });
  });
  test("si no se puede crear la ficha, se deshace la cuenta", async () => {
    h.insertDoctorError = { code: "XX", message: "boom" };
    expect(await createUser({ ...base, role: "medico" })).toEqual({ ok: false, error: "error" });
    expect(h.authDeleted).toEqual(["new1"]);
    expect(ops("profiles", "upsert")).toHaveLength(0);
  });
  test("si falla fijar el rol, se deshace la cuenta y la ficha", async () => {
    h.upsertError = { code: "23505", message: "duplicate key" };
    expect(await createUser({ ...base, role: "medico" })).toEqual({ ok: false, error: "error" });
    expect(h.authDeleted).toEqual(["new1"]);
    expect(ops("doctors", "delete")).toHaveLength(1);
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
      { id: "p1", role: "presidente", active: true, doctor_id: null, full_name: "Pres", tenant_id: TGG },
      { id: "a2", role: "administracion", active: true, doctor_id: null, full_name: null, tenant_id: TGG },
    ];
    expect(await setUserRole("a2", "medico")).toEqual({ ok: false, error: "medico_requiere_nombre" });
  });
});

describe("setUserActive", () => {
  test("desactivar bloquea el ingreso y desactiva la ficha del médico", async () => {
    expect(await setUserActive("m1", false)).toEqual({ ok: true });
    expect(ops("profiles", "update")[0].payload).toMatchObject({ active: false });
    expect(h.authUpdates[0]).toMatchObject({ id: "m1", attrs: { ban_duration: "876000h" } });
    expect(ops("doctors", "update")[0].payload).toEqual({ active: false });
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
});

describe("updateUserDetails / setUserPassword / deleteUser", () => {
  test("cambia email y nombre; el nombre del médico se refleja en su ficha", async () => {
    expect(await updateUserDetails("m1", { full_name: " Nuevo ", email: "NUEVO@x.com" })).toEqual({ ok: true });
    expect(h.authUpdates[0]).toMatchObject({ id: "m1", attrs: { email: "nuevo@x.com", email_confirm: true } });
    expect(ops("profiles", "update")[0].payload).toMatchObject({ full_name: "Nuevo" });
    expect(ops("doctors", "update")[0].payload).toMatchObject({ full_name: "Nuevo" });
  });
  test("email inválido o repetido", async () => {
    expect(await updateUserDetails("a1", { full_name: "N", email: "mal" })).toEqual({ ok: false, error: "email_invalido" });
    h.authUpdateError = { message: "Email address already registered" };
    expect(await updateUserDetails("a1", { full_name: "N", email: "otro@x.com" })).toEqual({ ok: false, error: "ya_existe" });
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
  test("eliminar: no a uno mismo ni al último Presidente", async () => {
    expect(await deleteUser("p1")).toEqual({ ok: false, error: "propio_rol" });
    h.actor = "a1";
    expect(await deleteUser("p1")).toEqual({ ok: false, error: "ultimo_presidente" });
    expect(h.authDeleted).toHaveLength(0);
  });
  test("eliminar a un médico desactiva su ficha (el historial queda)", async () => {
    expect(await deleteUser("m1")).toEqual({ ok: true });
    expect(h.authDeleted).toEqual(["m1"]);
    expect(ops("doctors", "update")[0].payload).toEqual({ active: false });
  });
  test("con historial en el sistema no se puede borrar", async () => {
    h.authDeleteError = { message: "Database error deleting user" };
    expect(await deleteUser("a1")).toEqual({ ok: false, error: "tiene_historial" });
    expect(ops("doctors", "update")).toHaveLength(0);
  });
});

describe("usuarios de otra ONG", () => {
  test("la lista solo trae perfiles de la ONG", async () => {
    const { listOrgUsers } = await import("./actions");
    const ids = (await listOrgUsers()).map((u) => u.id);
    expect(ids.sort()).toEqual(["a1", "m1", "p1"]);
  });
  test("no se pueden editar, ni cambiar la contraseña, ni borrar, ni bloquear", async () => {
    expect(await updateUserDetails("x1", { full_name: "N", email: "n@x.com" })).toEqual({ ok: false, error: "no_encontrado" });
    expect(await setUserPassword("x1", PW)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await deleteUser("x1")).toEqual({ ok: false, error: "no_encontrado" });
    expect(await setUserActive("x1", false)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await setUserRole("x1", "administracion")).toEqual({ ok: false, error: "no_encontrado" });
    expect(h.authUpdates).toHaveLength(0);
    expect(h.authDeleted).toHaveLength(0);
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
    for (const op of ops("profiles", "update")) expect(op.filters).toContainEqual(["tenant_id", TGG]);
  });
});
