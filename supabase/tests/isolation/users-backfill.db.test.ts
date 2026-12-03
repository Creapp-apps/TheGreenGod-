import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS } from "./fixtures";
import { collectIsolationGaps, gapKey } from "./guard";
import { localEnv, restAs, serviceRest, signJwt, signTenantServiceJwt } from "./rest";
import baseline from "./gaps.baseline.json";

// Task 8 (migración 0032): backfill de app_metadata.tenant_id desde profiles, alta de perfil estricta
// (solo ONG 'active' o 'provisioning') y alta de usuarios por GoTrue con app_metadata.

const PASS = "Iso-Backfill-Pass-2030!";
const E = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const decode = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());

let db: Client;
let admin: SupabaseClient;
const anonClient = () => {
  const env = localEnv();
  return createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
};

async function signIn(email: string) {
  const c = anonClient();
  const { data, error } = await c.auth.signInWithPassword({ email, password: PASS });
  if (error || !data.session) throw new Error(`signIn ${email}: ${error?.message}`);
  return { client: c, token: data.session.access_token };
}

/** Usuario real por GoTrue (admin createUser), con email que limpia cleanupTenants. */
async function gotrueUser(email: string, appMeta?: object, full_name?: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASS,
    email_confirm: true,
    user_metadata: full_name ? { full_name } : undefined,
    app_metadata: appMeta,
  });
  if (error || !data.user) throw new Error(`createUser ${email}: ${error?.message}`);
  return data.user.id;
}

const snapshot = async () =>
  (
    await db.query(
      `select u.id, u.raw_app_meta_data, p.tenant_id, p.role
         from auth.users u left join public.profiles p on p.id = u.id order by u.id`,
    )
  ).rows;

beforeAll(async () => {
  db = await getDb();
  const env = localEnv();
  admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  await seedTenants();
}, 120_000);

afterAll(async () => {
  await db.end();
  await cleanupTenants();
});

describe("backfill_users_tenant: usuario preexistente (legado) sin app_metadata.tenant_id", () => {
  test("(i) queda con el tenant de su perfil; un JWT nuevo lo trae y solo lee su ONG", async () => {
    const email = "iso-a-legacy@isolation.invalid";
    const id = await gotrueUser(email, { tenant_id: TENANTS.A.id });
    await db.query("update public.profiles set role = 'administracion' where id = $1", [id]);
    // simula un usuario anterior a la Fase 1: el perfil existe (en A) pero app_metadata no tiene tenant
    await db.query("update auth.users set raw_app_meta_data = raw_app_meta_data - 'tenant_id' where id = $1", [id]);
    expect((await db.query("select tenant_id from public.profiles where id = $1", [id])).rows).toEqual([{ tenant_id: TENANTS.A.id }]);

    const before = await signIn(email);
    expect(decode(before.token).app_metadata?.tenant_id).toBeUndefined();
    const blind = await restAs(before.token).select("contacts", "select=id,tenant_id");
    expect(blind.rows).toEqual([]); // sin tenant en el JWT la RLS no deja ver nada

    await db.query("select public.backfill_users_tenant()");
    const meta = (await db.query("select raw_app_meta_data from auth.users where id = $1", [id])).rows[0].raw_app_meta_data;
    expect(meta.tenant_id).toBe(TENANTS.A.id);
    expect(meta.provider).toBe("email"); // conserva el resto de app_metadata

    // la sesión vieja sigue con el JWT sin tenant hasta refrescarse
    expect((await restAs(before.token).select("contacts", "select=id")).rows).toEqual([]);
    // refrescar la sesión emite un JWT nuevo con el app_metadata actualizado
    const { data: refreshed, error: re } = await before.client.auth.refreshSession();
    expect(re).toBeNull();
    expect(decode(refreshed.session!.access_token).app_metadata.tenant_id).toBe(TENANTS.A.id);

    const after = await signIn(email);
    expect(decode(after.token).app_metadata.tenant_id).toBe(TENANTS.A.id);
    const seen = await restAs(after.token).select("contacts", "select=id,tenant_id");
    expect(seen.status).toBe(200);
    expect(seen.rows.length).toBeGreaterThan(0);
    expect(new Set((seen.rows as { tenant_id: string }[]).map((r) => r.tenant_id))).toEqual(new Set([TENANTS.A.id]));
  });

  test("(ii) app_metadata.tenant_id distinto al del perfil: falla nombrando al usuario y no cambia nada", async () => {
    for (const bad of [TENANTS.B.id, "no-es-uuid"]) {
      await db.query("begin");
      try {
        const { rows } = await db.query(
          "insert into auth.users (id, email, raw_app_meta_data) values (gen_random_uuid(), 'zz-conflict@isolation.invalid', $1) returning id",
          [JSON.stringify({ tenant_id: TENANTS.A.id })],
        );
        const id = rows[0].id as string;
        // se fuerza la discrepancia salteando el trigger de auth (que ya la impide)
        await db.query("set local session_replication_role = replica");
        await db.query("update auth.users set raw_app_meta_data = $2 where id = $1", [id, JSON.stringify({ tenant_id: bad })]);
        await db.query("set local session_replication_role = origin");
        await db.query("savepoint s");
        await expect(db.query("select public.backfill_users_tenant()")).rejects.toThrow(new RegExp(id));
        await db.query("rollback to savepoint s");
      } finally {
        await db.query("rollback");
      }
    }
  });

  test("(ii-b) un app_metadata.tenant_id null en JSON cuenta como ausente y se completa", async () => {
    await db.query("begin");
    try {
      const { rows } = await db.query(
        "insert into auth.users (id, email, raw_app_meta_data) values (gen_random_uuid(), 'zz-jsonnull@isolation.invalid', $1) returning id",
        [JSON.stringify({ tenant_id: TENANTS.B.id })],
      );
      const id = rows[0].id as string;
      await db.query("update auth.users set raw_app_meta_data = $2 where id = $1", [id, JSON.stringify({ tenant_id: null })]);
      await db.query("select public.backfill_users_tenant()");
      const m = (await db.query("select raw_app_meta_data from auth.users where id = $1", [id])).rows[0].raw_app_meta_data;
      expect(m.tenant_id).toBe(TENANTS.B.id);
    } finally {
      await db.query("rollback");
    }
  });

  test("(iii) usuario sin perfil: no se toca y se informa la cantidad en un NOTICE", async () => {
    await db.query("begin");
    const notices: string[] = [];
    const onNotice = (n: { message?: string }) => notices.push(n.message ?? "");
    db.on("notice", onNotice);
    try {
      const { rows } = await db.query(
        "insert into auth.users (id, email, raw_app_meta_data) values (gen_random_uuid(), 'zz-noprofile@isolation.invalid', $1) returning id, raw_app_meta_data",
        [JSON.stringify({ provider: "email" })],
      );
      await db.query("select public.backfill_users_tenant()");
      const after = await db.query("select raw_app_meta_data from auth.users where id = $1", [rows[0].id]);
      expect(after.rows[0].raw_app_meta_data).toEqual(rows[0].raw_app_meta_data);
      expect((await db.query("select 1 from public.profiles where id = $1", [rows[0].id])).rows).toHaveLength(0);
      expect(notices.some((m) => /sin perfil: [1-9]\d*/.test(m))).toBe(true);
    } finally {
      db.off("notice", onNotice);
      await db.query("rollback");
    }
  });

  test("(vi) correrlo dos veces no cambia nada (idempotente)", async () => {
    await db.query("select public.backfill_users_tenant()");
    const first = await snapshot();
    const { rows } = await db.query<{ n: number }>("select public.backfill_users_tenant() as n");
    expect(rows[0].n).toBe(0);
    expect(await snapshot()).toEqual(first);
  });

  test("solo postgres y service_role pueden ejecutarlo", async () => {
    for (const role of ["anon", "authenticated", "tenant_service", "public"]) {
      const { rows } = await db.query(
        role === "public"
          ? "select exists (select 1 from aclexplode((select proacl from pg_proc where proname = 'backfill_users_tenant')) a where a.grantee = 0) as ok"
          : "select has_function_privilege($1, 'public.backfill_users_tenant()', 'execute') as ok",
        role === "public" ? [] : [role],
      );
      expect(rows[0].ok, role).toBe(false);
    }
    const { rows } = await db.query("select has_function_privilege('service_role', 'public.backfill_users_tenant()', 'execute') as ok");
    expect(rows[0].ok).toBe(true);
    const authed = restAs(signJwt({ role: "authenticated", sub: TENANTS.A.id, app_metadata: { tenant_id: TENANTS.A.id } }));
    expect((await authed.rpc("backfill_users_tenant", {})).status).toBeGreaterThanOrEqual(400);
    expect((await restAs(signTenantServiceJwt(TENANTS.A.id)).rpc("backfill_users_tenant", {})).status).toBeGreaterThanOrEqual(400);
    expect((await serviceRest().rpc("backfill_users_tenant", {})).status).toBe(200);
  });
});

describe("alta de perfil estricta por estado de la ONG", () => {
  const newUser = async (email: string, appMeta?: object) =>
    (
      await db.query("insert into auth.users (id, email, raw_app_meta_data) values (gen_random_uuid(), $1, $2) returning id", [
        email,
        JSON.stringify(appMeta ?? {}),
      ])
    ).rows[0].id as string;
  const profileOf = async (id: string) => (await db.query("select tenant_id from public.profiles where id = $1", [id])).rows;

  test("(iv) ONG suspendida (C): ni en el INSERT ni en el UPDATE posterior se crea perfil", async () => {
    await db.query("begin");
    try {
      const a = await newUser("zz-susp1@isolation.invalid", { tenant_id: TENANTS.C.id });
      expect(await profileOf(a)).toEqual([]);
      const b = await newUser("zz-susp2@isolation.invalid");
      await db.query("update auth.users set raw_app_meta_data = $2 where id = $1", [b, JSON.stringify({ tenant_id: TENANTS.C.id })]);
      expect(await profileOf(b)).toEqual([]);
    } finally {
      await db.query("rollback");
    }
  });

  test("(iv) ONG cancelada tampoco", async () => {
    await db.query("begin");
    try {
      await db.query("insert into public.tenants (id, slug, name, status) values ($1, 'ong-e', 'E', 'cancelled')", [E]);
      const a = await newUser("zz-canc@isolation.invalid", { tenant_id: E });
      expect(await profileOf(a)).toEqual([]);
    } finally {
      await db.query("rollback");
    }
  });

  test("(iv) ONG en provisioning sí (el primer usuario se crea durante el alta de la ONG)", async () => {
    await db.query("begin");
    try {
      await db.query("insert into public.tenants (id, slug, name, status) values ($1, 'ong-e', 'E', 'provisioning')", [E]);
      const a = await newUser("zz-prov1@isolation.invalid", { tenant_id: E });
      expect(await profileOf(a)).toEqual([{ tenant_id: E }]);
      const b = await newUser("zz-prov2@isolation.invalid");
      await db.query("update auth.users set raw_app_meta_data = $2 where id = $1", [b, JSON.stringify({ tenant_id: E })]);
      expect(await profileOf(b)).toEqual([{ tenant_id: E }]);
    } finally {
      await db.query("rollback");
    }
  });

  test("(iv) ONG inexistente: no se crea perfil", async () => {
    await db.query("begin");
    try {
      const a = await newUser("zz-unk@isolation.invalid", { tenant_id: E });
      expect(await profileOf(a)).toEqual([]);
    } finally {
      await db.query("rollback");
    }
  });

  test("(iv) GoTrue con app_metadata de una ONG suspendida: la cuenta existe pero sin perfil", async () => {
    const id = await gotrueUser("iso-c-nuevo@isolation.invalid", { tenant_id: TENANTS.C.id });
    expect(await profileOf(id)).toEqual([]);
  });

  test("perfil existente en A y app_metadata pasa a otra ONG (aunque esté suspendida o no exista): falla", async () => {
    for (const other of [TENANTS.C.id, E, "no-es-uuid"]) {
      await db.query("begin");
      try {
        const id = await newUser("zz-move@isolation.invalid", { tenant_id: TENANTS.A.id });
        expect(await profileOf(id)).toEqual([{ tenant_id: TENANTS.A.id }]);
        await expect(
          db.query("update auth.users set raw_app_meta_data = $2 where id = $1", [id, JSON.stringify({ tenant_id: other })]),
        ).rejects.toThrow(/otro tenant/i);
      } finally {
        await db.query("rollback");
      }
    }
  });

  test("las funciones de alta siguen sin EXECUTE para anon/authenticated/tenant_service", async () => {
    for (const fn of ["valid_app_tenant(jsonb)", "handle_new_user()", "handle_user_tenant_set()"]) {
      for (const role of ["anon", "authenticated", "tenant_service"]) {
        const { rows } = await db.query("select has_function_privilege($1, $2, 'execute') as ok", [role, `public.${fn}`]);
        expect(rows[0].ok, `${role} ${fn}`).toBe(false);
      }
    }
  });
});

describe("(v) alta de usuarios como la hace ajustes/roles (GoTrue + upsert del rol)", () => {
  test("un perfil por usuario, en su ONG, con el rol elegido y sin duplicados", async () => {
    const cases = [
      { t: TENANTS.A.id, email: "iso-a-alta@isolation.invalid", role: "tesoreria" },
      { t: TENANTS.B.id, email: "iso-b-alta@isolation.invalid", role: "administracion" },
    ];
    for (const c of cases) {
      const id = await gotrueUser(c.email, { tenant_id: c.t }, "Alta Nueva");
      // el trigger ya creó el perfil (rol 'paciente') al escribirse app_metadata
      expect((await db.query("select tenant_id, role from public.profiles where id = $1", [id])).rows).toEqual([
        { tenant_id: c.t, role: "paciente" },
      ]);
      // mismo upsert que la acción (service_role, con tenant_id explícito)
      const up = await serviceRest().upsert("profiles", {
        id,
        role: c.role,
        full_name: "Alta Nueva",
        doctor_id: null,
        active: true,
        tenant_id: c.t,
      });
      expect(up.status, up.error).toBeLessThan(300);
      const { rows } = await db.query("select tenant_id, role, full_name from public.profiles where id = $1", [id]);
      expect(rows).toEqual([{ tenant_id: c.t, role: c.role, full_name: "Alta Nueva" }]);
      const s = await signIn(c.email);
      expect(decode(s.token).app_metadata.tenant_id).toBe(c.t);
    }
  });

  test("sin tenant_id en el upsert y con varias ONG activas, el alta falla (por eso la acción lo manda)", async () => {
    const id = await gotrueUser("iso-a-sintenant@isolation.invalid", { tenant_id: TENANTS.A.id });
    const up = await serviceRest().upsert("profiles", { id, role: "tesoreria", active: true });
    expect(up.status).toBeGreaterThanOrEqual(400);
    expect((await db.query("select role from public.profiles where id = $1", [id])).rows).toEqual([{ role: "paciente" }]);
  });

  test("upsert con la ONG equivocada no mueve el perfil", async () => {
    const id = await gotrueUser("iso-a-mover@isolation.invalid", { tenant_id: TENANTS.A.id });
    const up = await serviceRest().upsert("profiles", { id, role: "tesoreria", active: true, tenant_id: TENANTS.B.id });
    expect(up.status).toBeGreaterThanOrEqual(400);
    expect((await db.query("select tenant_id, role from public.profiles where id = $1", [id])).rows).toEqual([
      { tenant_id: TENANTS.A.id, role: "paciente" },
    ]);
  });
});

describe("guardia", () => {
  test("sin brechas nuevas respecto de la línea base", async () => {
    const keys = (await collectIsolationGaps(db)).map(gapKey);
    expect(keys.filter((k) => !(baseline as string[]).includes(k))).toEqual([]);
  });
});
