import { beforeEach, describe, expect, test, vi } from "vitest";

// Task 12 de la Fase 2 (spec §12.5, auth): IDOR de las server actions de /admin/ajustes/roles, capa unitaria.
// Se simula SOLO el cliente admin (service_role, ve todas las ONG) con tablas en memoria; users.ts y reset.ts son
// los reales. Se verifica que TODA consulta y escritura de las actions filtra por la ONG de la sesión, que un id
// de otra ONG responde `no_encontrado` sin escribir nada, y que tenant_id/slug falsos en el cuerpo, los headers
// o las cookies se ignoran. La prueba contra la base real está en supabase/tests/isolation/roles-idor.db.test.ts.

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

type Row = Record<string, unknown>;
type Filter = [kind: string, col: string, val: unknown];
type Op = { table: string; op: string; filters: Filter[]; payload?: unknown };

const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  ops: [] as { table: string; op: string; filters: [string, string, unknown][]; payload?: unknown }[],
  auth: [] as { fn: string; id?: string; attrs?: unknown }[],
  headerReads: 0,
  dbIds: [] as string[],
  seq: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => {
    h.headerReads++;
    return new Headers({ "x-tenant-id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", host: "ong-b.localhost" });
  },
  cookies: async () => {
    h.headerReads++;
    return { get: () => ({ name: "tenant_id", value: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }), getAll: () => [] };
  },
}));
// ONG del Host firmado por el proxy (la de la sesión, A): el enlace de invitación se arma con su host (Task 23).
// Los headers sin firmar de arriba (de B) nunca llegan a getTenant.
vi.mock("@/lib/tenant/current", () => ({
  getTenant: async () => ({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", slug: "ong-a", name: "ONG A", host: "ong-a.localhost" }),
}));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => ({
    id: "pa",
    role: "presidente",
    full_name: null,
    doctor_id: null,
    active: true,
    tenantId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  })),
}));

vi.mock("@/lib/platform/db", () => {
  const matches = (r: Record<string, unknown>, fs: [string, string, unknown][]) =>
    fs.every(([k, c, v]) =>
      k === "eq" || k === "is" ? r[c] === v : k === "neq" ? r[c] !== v : k === "gt" ? String(r[c]) > String(v) : true,
    );
  const from = (table: string) => {
    const o: { table: string; op: string; filters: [string, string, unknown][]; payload?: unknown } = { table, op: "select", filters: [] };
    const rows = () => (h.tables[table] ??= []);
    const run = () => {
      h.ops.push({ ...o, filters: [...o.filters] });
      if (o.op === "insert" || o.op === "upsert") {
        const list = (Array.isArray(o.payload) ? o.payload : [o.payload]) as Record<string, unknown>[];
        const out = list.map((p) => ({ id: p.id ?? `gen${++h.seq}`, ...p }));
        for (const r of out) {
          const i = o.op === "upsert" ? rows().findIndex((x) => x.id === r.id) : -1;
          if (i >= 0) rows()[i] = { ...rows()[i], ...r };
          else rows().push(r);
        }
        return { data: out, error: null };
      }
      const hit = rows().filter((r) => matches(r, o.filters));
      if (o.op === "update") for (const r of hit) Object.assign(r, o.payload);
      if (o.op === "delete") h.tables[table] = rows().filter((r) => !hit.includes(r));
      return { data: hit.map((r) => ({ ...r })), error: null };
    };
    const b: Record<string, unknown> = {};
    const chain = (fn: (...a: unknown[]) => void) => (...a: unknown[]) => (fn(...a), b);
    b.select = chain(() => {});
    b.eq = chain((c, v) => o.filters.push(["eq", c as string, v]));
    b.neq = chain((c, v) => o.filters.push(["neq", c as string, v]));
    b.is = chain((c, v) => o.filters.push(["is", c as string, v]));
    b.gt = chain((c, v) => o.filters.push(["gt", c as string, v]));
    b.insert = chain((p) => ((o.op = "insert"), (o.payload = p)));
    b.upsert = chain((p) => ((o.op = "upsert"), (o.payload = p)));
    b.update = chain((p) => ((o.op = "update"), (o.payload = p)));
    b.delete = chain(() => (o.op = "delete"));
    b.single = async () => {
      const r = run();
      return { data: r.data[0] ?? null, error: r.data[0] ? null : { code: "PGRST116" } };
    };
    b.maybeSingle = async () => ({ data: run().data[0] ?? null, error: null });
    b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej);
    return b;
  };
  const authUser = (id: string) => ({ id, app_metadata: { tenant_id: (h.tables.profiles ?? []).find((p) => p.id === id)?.tenant_id } });
  return {
    createPlatformClient: () => ({
      from,
      auth: {
        admin: {
          createUser: async (attrs: Record<string, unknown>) => {
            const id = `new${++h.seq}`;
            h.auth.push({ fn: "createUser", id, attrs });
            const tenant = (attrs.app_metadata as { tenant_id: string }).tenant_id;
            (h.tables.profiles ??= []).push({ id, tenant_id: tenant, role: "paciente", active: true, doctor_id: null, full_name: null });
            return { data: { user: { id, app_metadata: attrs.app_metadata } }, error: null };
          },
          updateUserById: async (id: string, attrs: unknown) => (h.auth.push({ fn: "updateUserById", id, attrs }), { data: { user: authUser(id) }, error: null }),
          deleteUser: async (id: string) => {
            h.auth.push({ fn: "deleteUser", id });
            for (const t of ["profiles", "tenant_users", "password_resets"]) {
              h.tables[t] = (h.tables[t] ?? []).filter((r) => r.id !== id && r.auth_user_id !== id);
            }
            return { data: {}, error: null };
          },
          getUserById: async (id: string) => (h.auth.push({ fn: "getUserById", id }), { data: { user: { ...authUser(id), last_sign_in_at: null } }, error: null }),
        },
      },
    }),
  };
});

// Las actions piden los datos de la ONG a getTenantDb(tenantId de la sesión): acá devuelve el mismo simulador en
// memoria (sin el filtro automático de ONG de db.ts: así `unscoped()` exige que la propia action ya acote a A).
// getTenantDb real (filtros, insert/upsert con tenant_id) se prueba en src/lib/tenant/db.test.ts.
vi.mock("@/lib/tenant/db", async (orig) => {
  const { createPlatformClient } = await import("@/lib/platform/db");
  return {
    ...(await orig<object>()),
    getTenantDb: (tenantId: string) => {
      h.dbIds.push(tenantId);
      return { tenantId, mode: "filter", from: createPlatformClient().from };
    },
  };
});

import * as actions from "./actions";

/** Tablas con datos de la ONG: toda operación debe llevar tenant_id = A (filtro o columna del insert). */
const TENANT_TABLES = ["profiles", "tenant_users", "doctors", "password_resets"];

function seed() {
  const p = (id: string, tenant: string, role: string, doctor_id: string | null = null): Row => ({
    id,
    tenant_id: tenant,
    role,
    active: true,
    doctor_id,
    full_name: `${role} ${id}`,
  });
  const tu = (id: string, tenant: string): Row => ({
    auth_user_id: id,
    tenant_id: tenant,
    login_email: `${id}@ong.test`,
    alias_email: `u_${id}@t-x.id.miong.invalid`,
    disabled_at: null,
  });
  h.tables = {
    profiles: [p("pa", A, "presidente"), p("ta", A, "tesoreria"), p("pb", B, "presidente"), p("mb", B, "medico", "db"), p("tb", B, "tesoreria")],
    tenant_users: [tu("pa", A), tu("ta", A), tu("pb", B), tu("mb", B), tu("tb", B)],
    doctors: [
      { id: "db", tenant_id: B, full_name: "medico mb", active: true },
      { id: "dbx", tenant_id: B, full_name: "Dra. Compartida", active: false },
    ],
    password_resets: [{ id: "rb", tenant_id: B, auth_user_id: "tb", kind: "invite", used_at: null, expires_at: "2999-01-01T00:00:00.000Z" }],
    tenants: [{ id: A, name: "ONG A" }, { id: B, name: "ONG B" }],
  };
}

const snapshotB = () =>
  JSON.stringify(
    Object.fromEntries(Object.entries(h.tables).map(([t, rows]) => [t, rows.filter((r) => r.tenant_id === B || r.id === B)])),
  );

/** Operaciones sobre tablas de la ONG que no quedan acotadas a A. */
function unscoped(): string[] {
  return (h.ops as Op[])
    .filter((o) => TENANT_TABLES.includes(o.table))
    .filter((o) => {
      if (o.op === "insert" || o.op === "upsert") {
        const list = (Array.isArray(o.payload) ? o.payload : [o.payload]) as Row[];
        return !list.every((r) => r.tenant_id === A);
      }
      return !o.filters.some(([k, c, v]) => k === "eq" && c === "tenant_id" && v === A);
    })
    .map((o) => `${o.op} ${o.table} ${JSON.stringify(o.filters)}`);
}

const writes = () => (h.ops as Op[]).filter((o) => o.op !== "select");
const spoof = { tenant_id: B, tenantId: B, slug: "ong-b", "x-tenant-id": B };
const PW = "unaclavelarga1";

/** Ataque por cada action que recibe un userId de otra ONG. */
const BY_USER_ID: Record<string, (id: string) => Promise<unknown>> = {
  updateUserDetails: (id) => actions.updateUserDetails(id, { full_name: "Pisado", email: "pisado@ong.test", ...spoof } as never),
  setUserPassword: (id) => actions.setUserPassword(id, PW),
  deleteUser: (id) => actions.deleteUser(id),
  setUserRole: (id) => actions.setUserRole(id, "medico"),
  setUserActive: (id) => actions.setUserActive(id, false),
};
const WITHOUT_ID = ["listOrgUsers", "createUser"];

beforeEach(() => {
  seed();
  h.ops = [];
  h.auth = [];
  h.headerReads = 0;
  h.dbIds = [];
  h.seq = 0;
});

describe("IDOR de /admin/ajustes/roles (cliente admin simulado; users.ts y reset.ts reales)", () => {
  test("inventario: toda action exportada tiene caso de ataque", () => {
    const exported = Object.entries(actions)
      .filter(([, v]) => typeof v === "function")
      .map(([k]) => k)
      .sort();
    expect(exported).toEqual([...Object.keys(BY_USER_ID), ...WITHOUT_ID].sort());
  });

  describe.each(Object.keys(BY_USER_ID))("%s", (name) => {
    test.each(["pb", "mb", "tb"])("con el id %s de la ONG B: no_encontrado, sin escrituras ni llamadas a Auth", async (victim) => {
      const before = snapshotB();
      expect(await BY_USER_ID[name](victim)).toEqual({ ok: false, error: "no_encontrado" });
      expect(writes()).toEqual([]);
      expect(h.auth).toEqual([]);
      expect(unscoped()).toEqual([]);
      expect(snapshotB()).toBe(before);
      expect(h.headerReads).toBe(0);
    });
  });

  test("listOrgUsers: solo filas de A, toda consulta filtrada por A, sin alias en la respuesta", async () => {
    const list = await actions.listOrgUsers();
    expect(list.map((u) => u.id).sort()).toEqual(["pa", "ta"]);
    expect(JSON.stringify(list)).not.toMatch(/miong\.invalid/);
    expect(unscoped()).toEqual([]);
    expect(h.auth.every((c) => ["pa", "ta"].includes(c.id!))).toBe(true);
    expect(h.headerReads).toBe(0);
  });

  test("createUser con tenant_id/slug de B en el cuerpo: todo se escribe en A", async () => {
    const before = snapshotB();
    const res = await actions.createUser({ email: "nuevo@ong.test", full_name: "Nuevo", role: "tesoreria", invite: false, password: PW, ...spoof } as never);
    expect(res).toEqual({ ok: true, invited: false });
    const created = h.auth.find((c) => c.fn === "createUser")!;
    expect((created.attrs as { app_metadata: unknown }).app_metadata).toEqual({ tenant_id: A });
    expect(unscoped()).toEqual([]);
    expect(snapshotB()).toBe(before);
    expect(h.headerReads).toBe(0);
  });

  test("createUser Médico con el nombre de una ficha inactiva de B: no la toca, crea una en A", async () => {
    const before = snapshotB();
    const res = await actions.createUser({ email: "medica@ong.test", full_name: "Dra. Compartida", role: "medico", invite: false, password: PW });
    expect(res.ok).toBe(true);
    expect(unscoped()).toEqual([]);
    expect(snapshotB()).toBe(before);
    const newDoc = (h.tables.doctors as Row[]).find((d) => d.full_name === "Dra. Compartida" && d.tenant_id === A);
    expect(newDoc).toBeDefined();
  });

  test("createUser con invitación: toda escritura (incluido el enlace) queda en A y la respuesta no trae el alias", async () => {
    const res = await actions.createUser({ email: "invitada@ong.test", full_name: "Invitada", role: "administracion", ...spoof } as never);
    expect(res.ok).toBe(true);
    expect(JSON.stringify(res)).not.toMatch(/miong\.invalid/);
    expect(unscoped()).toEqual([]);
    expect((h.tables.password_resets as Row[]).filter((r) => r.tenant_id === A)).toHaveLength(1);
  });

  test("controles con ids de A: las mismas actions sí actúan, siempre acotadas a A", async () => {
    expect(await actions.updateUserDetails("ta", { full_name: "Teso", email: "teso2@ong.test", ...spoof } as never)).toEqual({ ok: true });
    expect(await actions.setUserPassword("ta", PW)).toEqual({ ok: true });
    expect(await actions.setUserRole("ta", "administracion")).toEqual({ ok: true });
    expect(await actions.setUserActive("ta", false)).toEqual({ ok: true });
    expect(await actions.deleteUser("ta")).toEqual({ ok: true });
    expect(unscoped()).toEqual([]);
    expect(new Set(h.dbIds)).toEqual(new Set([A]));
    expect(h.auth.every((c) => c.id === "ta")).toBe(true);
    expect(h.headerReads).toBe(0);
  });
});
