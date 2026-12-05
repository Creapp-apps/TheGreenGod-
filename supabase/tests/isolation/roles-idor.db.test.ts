import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { buildAlias, isAlias } from "@/lib/identity/alias";
import { getDb } from "./db";
import { cleanupTenants, ROLE_KEYS, seedEmail, seedTenants, TENANT_KEYS, TENANTS, type RoleKey, type Seeded, type TenantKey } from "./fixtures";
import { localEnv } from "./rest";

// Task 12 de la Fase 2 (spec §12.5, auth): IDOR de las server actions de /admin/ajustes/roles contra la base local
// real (GoTrue + Postgres) con las 3 ONG de seedTenants. La sesión es la del Presidente de A (requirePermission
// simulado: es lo único que se simula, junto con next/cache y next/headers). Cada action se llama con ids de B y
// de C y con tenant_id/slug falsos en el cuerpo, en los headers y en las cookies: responde `no_encontrado` (o
// actúa solo en A) y la huella de B y C no cambia. El inventario de actions sale del módulo: una action nueva sin
// caso de ataque hace fallar el test.

const h = vi.hoisted(() => ({
  actor: null as null | { id: string; tenantId: string },
  headerReads: 0,
  fakeTenant: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// Headers y cookies que apuntan a la ONG B: si una action los leyera para elegir la ONG, se notaría.
vi.mock("next/headers", () => ({
  headers: async () => {
    h.headerReads++;
    return new Headers({ "x-tenant-id": h.fakeTenant, "x-tenant-slug": "ong-b", host: "ong-b.localhost" });
  },
  cookies: async () => {
    h.headerReads++;
    const all = [
      { name: "tenant_id", value: h.fakeTenant },
      { name: "x-tenant-id", value: h.fakeTenant },
    ];
    return { get: (n: string) => all.find((c) => c.name === n), getAll: () => all, has: (n: string) => all.some((c) => c.name === n) };
  },
}));
// ONG del Host firmado por el proxy: la del actor (el enlace de invitación usa su host, Task 23). Los headers sin
// firmar de arriba (de B) nunca llegan a getTenant.
vi.mock("@/lib/tenant/current", () => ({
  getTenant: async () => {
    if (!h.actor) throw new Error("sin actor");
    return { id: h.actor.tenantId, slug: "ong", name: "ONG", host: "ong.localhost" };
  },
}));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => {
    if (!h.actor) throw new Error("sin actor");
    return { id: h.actor.id, role: "presidente", full_name: null, doctor_id: null, active: true, tenantId: h.actor.tenantId };
  }),
}));

type Actions = typeof import("@/app/admin/ajustes/roles/actions");
let actions: Actions;
let db: Client;
let seeded: Seeded;
const PW = "Iso-Idor-Pass-2030!";
const tid = (k: TenantKey) => TENANTS[k].id;
const uid = (k: TenantKey, r: RoleKey) => seeded.users[`${k}:${r}`].id;
/** Usuarios de Auth creados por las actions (no siguen el patrón iso-%): se borran al final. */
const created: string[] = [];

/** Huella de todo lo que una action de roles podría tocar en las ONG dadas: perfiles, cuentas, fichas, enlaces. */
async function fingerprint(keys: TenantKey[]): Promise<Record<string, string>> {
  const ids = keys.map(tid);
  const q = async (sql: string) => {
    const { rows } = await db.query(
      `select count(*)::int n, md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by to_jsonb(x)::text), '')) h from (${sql}) x`,
      [ids],
    );
    return `${rows[0].n}:${rows[0].h}`;
  };
  return {
    profiles: await q("select * from public.profiles where tenant_id = any($1::uuid[])"),
    tenant_users: await q("select * from public.tenant_users where tenant_id = any($1::uuid[])"),
    doctors: await q("select * from public.doctors where tenant_id = any($1::uuid[])"),
    password_resets: await q("select * from public.password_resets where tenant_id = any($1::uuid[])"),
    auth_users: await q(
      `select id, email, encrypted_password, banned_until, updated_at, raw_app_meta_data, raw_user_meta_data from auth.users
        where id in (select id from public.profiles where tenant_id = any($1::uuid[]))`,
    ),
  };
}

/** Cuerpo con datos de ONG falsos que la action debe ignorar. */
const spoof = { tenant_id: tid("B"), tenantId: tid("B"), slug: "ong-b", "x-tenant-id": tid("B") };

beforeAll(async () => {
  const env = localEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.ANON_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
  // getTenantDb: plan A por defecto en local; TENANT_DB_MODE=filter en el entorno corre la misma suite con el plan B
  process.env.SUPABASE_JWT_SECRET = env.JWT_SECRET;
  process.env.TENANT_DB_MODE = process.env.TENANT_DB_MODE === "filter" ? "filter" : "jwt";
  process.env.SITE_URL = "http://localhost:3000";
  delete process.env.RESEND_API_KEY; // mailer de consola: nunca sale un mail real
  db = await getDb();
  seeded = await seedTenants();
  // fila de tenant_users para cada usuario sembrado (el catálogo ya trae la del presidente)
  for (const k of TENANT_KEYS) {
    for (const r of ROLE_KEYS) {
      await db.query(
        `insert into public.tenant_users (auth_user_id, tenant_id, login_email, alias_email) values ($1, $2, $3, $4)
         on conflict (auth_user_id) do nothing`,
        [uid(k, r), tid(k), seedEmail(k, r), buildAlias(tid(k), uid(k, r))],
      );
    }
  }
  actions = await import("@/app/admin/ajustes/roles/actions");
  h.actor = { id: uid("A", "presidente"), tenantId: tid("A") };
}, 120_000);

afterAll(async () => {
  const env = localEnv();
  const { createClient } = await import("@supabase/supabase-js");
  const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  for (const id of created) await admin.auth.admin.deleteUser(id);
  await db.end();
  await cleanupTenants();
});

/** Ids de víctima: todos los usuarios de B y de C. */
const victims = () => (["B", "C"] as const).flatMap((k) => ROLE_KEYS.map((r) => ({ name: `${k}:${r}`, id: uid(k, r) })));

type Case = {
  /** Ataque con ids de otra ONG: cada llamada debe devolver `no_encontrado`. */
  attack: (victimId: string) => Promise<unknown>;
  /** La misma action con un id propio funciona (el `no_encontrado` no es vacío). */
  control: () => Promise<void>;
};

/** Casos por cada action que recibe un userId. listOrgUsers y createUser no reciben ids: tienen su propio test. */
const BY_USER_ID: Record<string, Case> = {
  updateUserDetails: {
    attack: (id) => actions.updateUserDetails(id, { full_name: "Pisado", email: "pisado@ong.test", ...spoof } as never),
    control: async () => {
      const id = uid("A", "tesoreria");
      expect(await actions.updateUserDetails(id, { full_name: "Teso A", email: "teso-a-nuevo@ong.test" })).toEqual({ ok: true });
      const { rows } = await db.query("select login_email from public.tenant_users where auth_user_id = $1", [id]);
      expect(rows).toEqual([{ login_email: "teso-a-nuevo@ong.test" }]);
    },
  },
  setUserPassword: {
    attack: (id) => actions.setUserPassword(id, PW),
    control: async () => expect(await actions.setUserPassword(uid("A", "paciente"), PW)).toEqual({ ok: true }),
  },
  deleteUser: {
    attack: (id) => actions.deleteUser(id),
    control: async () => {
      const res = await actions.createUser({ email: "borrable-a@ong.test", full_name: "Borrable", role: "tesoreria", invite: false, password: PW });
      expect(res.ok).toBe(true);
      const { rows } = await db.query("select auth_user_id from public.tenant_users where tenant_id = $1 and login_email = 'borrable-a@ong.test'", [tid("A")]);
      expect(await actions.deleteUser(rows[0].auth_user_id)).toEqual({ ok: true });
    },
  },
  setUserRole: {
    attack: (id) => actions.setUserRole(id, "medico"),
    control: async () => {
      const id = uid("A", "paciente");
      expect(await actions.setUserRole(id, "tesoreria")).toEqual({ ok: true });
      expect(await actions.setUserRole(id, "paciente")).toEqual({ ok: true });
    },
  },
  setUserActive: {
    attack: (id) => actions.setUserActive(id, false),
    control: async () => {
      const id = uid("A", "administracion");
      expect(await actions.setUserActive(id, false)).toEqual({ ok: true });
      const { rows } = await db.query("select disabled_at is not null as off from public.tenant_users where auth_user_id = $1", [id]);
      expect(rows).toEqual([{ off: true }]);
      expect(await actions.setUserActive(id, true)).toEqual({ ok: true });
    },
  },
};
const WITHOUT_ID = ["listOrgUsers", "createUser"];

describe("IDOR de /admin/ajustes/roles contra la base real (sesión: Presidente de A)", () => {
  test("inventario: toda action exportada del módulo tiene caso de ataque", () => {
    const exported = Object.entries(actions)
      .filter(([, v]) => typeof v === "function")
      .map(([k]) => k)
      .sort();
    expect(exported).toEqual([...Object.keys(BY_USER_ID), ...WITHOUT_ID].sort());
  });

  test.each(Object.keys(BY_USER_ID))("%s con el id de cada usuario de B y de C: no_encontrado y B/C intactas", async (name) => {
    const before = await fingerprint(["B", "C"]);
    const fails: string[] = [];
    for (const v of victims()) {
      const res = await BY_USER_ID[name].attack(v.id);
      if (JSON.stringify(res) !== JSON.stringify({ ok: false, error: "no_encontrado" })) fails.push(`${v.name}: ${JSON.stringify(res)}`);
    }
    expect(fails, fails.join("\n")).toEqual([]);
    expect(await fingerprint(["B", "C"])).toEqual(before);
  });

  test.each(Object.keys(BY_USER_ID))("%s: control positivo con un id de A (y B/C intactas)", async (name) => {
    const before = await fingerprint(["B", "C"]);
    await BY_USER_ID[name].control();
    expect(await fingerprint(["B", "C"])).toEqual(before);
  });

  test("listOrgUsers: solo usuarios de A, con su email real (nunca alias ni datos de B/C)", async () => {
    const list = await actions.listOrgUsers();
    const ids = new Set(list.map((u) => u.id));
    for (const r of ROLE_KEYS) expect(ids.has(uid("A", r)), `falta A:${r}`).toBe(true);
    for (const v of victims()) expect(ids.has(v.id), `aparece ${v.name}`).toBe(false);
    const text = JSON.stringify(list);
    expect(text).not.toMatch(/miong\.invalid/);
    expect(text).not.toMatch(/iso-[bc]-/);
    for (const u of list) if (u.email) expect(isAlias(u.email)).toBe(false);
  });

  test("createUser con tenant_id/slug de B en el cuerpo: la cuenta nace en A y B/C no cambian", async () => {
    const before = await fingerprint(["B", "C"]);
    const res = await actions.createUser({ email: "nuevo-a@ong.test", full_name: "Nuevo A", role: "tesoreria", invite: false, password: PW, ...spoof } as never);
    expect(res).toEqual({ ok: true, invited: false });
    const { rows } = await db.query(
      `select tu.tenant_id, p.tenant_id as profile_tenant, u.raw_app_meta_data ->> 'tenant_id' as jwt_tenant, u.email
         from public.tenant_users tu join public.profiles p on p.id = tu.auth_user_id join auth.users u on u.id = tu.auth_user_id
        where tu.login_email = 'nuevo-a@ong.test'`,
    );
    expect(rows).toHaveLength(1);
    created.push((await db.query("select auth_user_id from public.tenant_users where login_email = 'nuevo-a@ong.test'")).rows[0].auth_user_id);
    expect([rows[0].tenant_id, rows[0].profile_tenant, rows[0].jwt_tenant]).toEqual([tid("A"), tid("A"), tid("A")]);
    expect(isAlias(rows[0].email)).toBe(true);
    expect(await fingerprint(["B", "C"])).toEqual(before);
  });

  test("createUser con invitación: el resultado no trae el alias (solo el enlace si el mail no sale)", async () => {
    const res = await actions.createUser({ email: "invitado-a@ong.test", full_name: "Invitado A", role: "administracion" });
    expect(res.ok).toBe(true);
    expect(JSON.stringify(res)).not.toMatch(/miong\.invalid/);
    created.push((await db.query("select auth_user_id from public.tenant_users where login_email = 'invitado-a@ong.test'")).rows[0].auth_user_id);
  });

  test("createUser Médico con el nombre de una ficha inactiva de B: no la reutiliza (crea una en A)", async () => {
    const { rows: doc } = await db.query(
      "insert into public.doctors (tenant_id, full_name, active) values ($1, 'Dra. Compartida', false) returning id",
      [tid("B")],
    );
    const before = await fingerprint(["B", "C"]);
    const res = await actions.createUser({ email: "medica-a@ong.test", full_name: "Dra. Compartida", role: "medico", invite: false, password: PW });
    expect(res.ok).toBe(true);
    const { rows } = await db.query(
      `select p.doctor_id, d.tenant_id from public.tenant_users tu join public.profiles p on p.id = tu.auth_user_id
         join public.doctors d on d.id = p.doctor_id where tu.login_email = 'medica-a@ong.test'`,
    );
    created.push((await db.query("select auth_user_id from public.tenant_users where login_email = 'medica-a@ong.test'")).rows[0].auth_user_id);
    expect(rows).toHaveLength(1);
    expect(rows[0].doctor_id).not.toBe(doc[0].id);
    expect(rows[0].tenant_id).toBe(tid("A"));
    expect(await fingerprint(["B", "C"])).toEqual(before);
  });

  test("updateUserDetails con el email de ingreso de un usuario de B: se acepta en A (unicidad por ONG) y B no cambia", async () => {
    // los emails sembrados son .invalid (la app los rechaza como email de ingreso): B recibe uno real primero
    await db.query("update public.tenant_users set login_email = 'compartido@ong.test' where auth_user_id = $1", [uid("B", "medico")]);
    try {
      const before = await fingerprint(["B", "C"]);
      expect(await actions.updateUserDetails(uid("A", "medico"), { full_name: "medico A", email: "compartido@ong.test" })).toEqual({ ok: true });
      expect(await fingerprint(["B", "C"])).toEqual(before);
    } finally {
      await db.query("update public.tenant_users set login_email = $2 where auth_user_id = $1", [uid("B", "medico"), seedEmail("B", "medico")]);
    }
  });

  test("último presidente por ONG: con B llena de presidentes, A no puede quedarse sin el suyo", async () => {
    // B con dos presidentes activos; el actor simulado es otro usuario de A (requirePermission está simulado).
    await db.query("update public.profiles set role = 'presidente' where id = $1", [uid("B", "administracion")]);
    try {
      h.actor = { id: uid("A", "administracion"), tenantId: tid("A") };
      expect(await actions.setUserRole(uid("A", "presidente"), "tesoreria")).toEqual({ ok: false, error: "ultimo_presidente" });
      expect(await actions.setUserActive(uid("A", "presidente"), false)).toEqual({ ok: false, error: "ultimo_presidente" });
      expect(await actions.deleteUser(uid("A", "presidente"))).toEqual({ ok: false, error: "ultimo_presidente" });
      const { rows } = await db.query("select role, active from public.profiles where id = $1", [uid("A", "presidente")]);
      expect(rows).toEqual([{ role: "presidente", active: true }]);
    } finally {
      h.actor = { id: uid("A", "presidente"), tenantId: tid("A") };
      await db.query("update public.profiles set role = 'administracion' where id = $1", [uid("B", "administracion")]);
    }
  });

  test("ninguna action leyó headers ni cookies (la ONG sale solo de requirePermission)", () => {
    expect(h.headerReads).toBe(0);
  });
});
