import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { buildAlias, isAlias } from "@/lib/identity/alias";
import { hashToken } from "@/lib/identity/tokens";
import { getDb } from "./db";
import { asUser, cleanupTenants, ROLE_KEYS, seedEmail, seedTenants, TENANT_KEYS, TENANTS, type Seeded } from "./fixtures";
import { collectIsolationGaps, gapKey } from "./guard";
import { localEnv, restAs, serviceRest, signJwt, signTenantServiceJwt } from "./rest";
import { SEEDED_TABLES } from "./seed-catalog";
import { totp } from "./totp";

// Task 3 de la Fase 2 (migración 0035): tablas de identidad por ONG, tenant `_platform`, backfill de alias,
// RLS de tenant_users y funciones de plataforma (tenant_user_for_login, login_throttle_hit).

const TGG = "00000000-0000-4000-8000-000000000001";
const PLATFORM_TENANT = "00000000-0000-4000-8000-0000000000ff";
const PLATFORM_ONLY = ["password_resets", "login_throttle", "platform_admins"];
const PASS = "Iso-Identity-Pass-2030!";

let db: Client;
let admin: SupabaseClient;

const anonClient = () => {
  const env = localEnv();
  return createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
};

/** Corre `fn` dentro de una transacción que siempre se revierte. */
async function inTx<T>(fn: () => Promise<T>): Promise<T> {
  await db.query("begin");
  try {
    return await fn();
  } finally {
    await db.query("rollback");
  }
}

/** Código de error de Postgres que lanza `p` (o null si no falla). */
async function pgCode(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as { code?: string }).code ?? "sin-codigo";
  }
}

/**
 * La migración crea backfill_tenant_users(), la ejecuta y la borra. Para probar exactamente ese código, el test la
 * recrea desde el archivo de la migración (entre los marcadores <backfill_tenant_users>).
 */
const BACKFILL_SQL = (() => {
  const sql = readFileSync(new URL("../../migrations/0035_identity.sql", import.meta.url), "utf8");
  const m = sql.match(/-- <backfill_tenant_users>\n([\s\S]*?)-- <\/backfill_tenant_users>/);
  if (!m) throw new Error("0035_identity.sql sin los marcadores de backfill_tenant_users");
  return m[1];
})();
const createBackfill = () => db.query(BACKFILL_SQL);
const dropBackfill = () => db.query("drop function if exists public.backfill_tenant_users()");

beforeAll(async () => {
  db = await getDb();
  const env = localEnv();
  admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
});

afterAll(async () => {
  await db.end();
  await cleanupTenants();
});

describe("tenant _platform", () => {
  test("existe con uuid fijo, slug _platform y activa", async () => {
    const { rows } = await db.query("select slug, status from public.tenants where id = $1", [PLATFORM_TENANT]);
    expect(rows).toEqual([{ slug: "_platform", status: "active" }]);
  });

  // El fallback de ONG única (sole_active_tenant) se retiró en 0041: ver tenant-service-trim.db.test.ts.
});

describe("(a) backfill: usuarios con perfil pasan a alias + tenant_users", () => {
  test("tras db:reset, todo usuario con perfil tiene fila en tenant_users y su email es el alias", async () => {
    const { rows } = await db.query(
      `select u.id, u.email, tu.alias_email from auth.users u
         join public.profiles p on p.id = u.id
         left join public.tenant_users tu on tu.auth_user_id = u.id
        where tu.auth_user_id is null or u.email is distinct from tu.alias_email`,
    );
    expect(rows).toEqual([]);
  });

  test("la migración no deja la función de backfill", async () => {
    const { rows } = await db.query("select to_regprocedure('public.backfill_tenant_users()') as f");
    expect(rows[0].f).toBeNull();
  });

  test("usuario previo (GoTrue): queda con alias, conserva la contraseña y entra solo con el alias", async () => {
    const realEmail = "Iso-Legacy-Identity@Isolation.Invalid";
    const { data, error } = await admin.auth.admin.createUser({
      email: realEmail,
      password: PASS,
      email_confirm: true,
      app_metadata: { tenant_id: TGG },
    });
    if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
    const id = data.user.id;
    // usuario sin perfil (sin app_metadata): el backfill no lo toca
    const orphan = await admin.auth.admin.createUser({ email: "iso-z-identity-orphan@isolation.invalid", password: PASS, email_confirm: true });
    if (orphan.error || !orphan.data.user) throw new Error(`createUser orphan: ${orphan.error?.message}`);
    const orphanId = orphan.data.user.id;
    try {
      // un cambio de email pendiente no debe sobrevivir al swap (podría revertir el alias)
      await db.query(
        "update auth.users set email_change = 'pendiente@isolation.invalid', email_change_token_new = 'tok-new', email_change_token_current = 'tok-cur' where id = $1",
        [id],
      );
      await createBackfill();
      const before = (await db.query("select encrypted_password from auth.users where id = $1", [id])).rows[0];
      const { rows: n } = await db.query("select public.backfill_tenant_users() as n");
      expect(n[0].n).toBeGreaterThanOrEqual(1);

      const { rows: tu } = await db.query(
        "select tenant_id, login_email, alias_email, disabled_at from public.tenant_users where auth_user_id = $1",
        [id],
      );
      expect(tu).toHaveLength(1);
      const alias = tu[0].alias_email as string;
      expect({ ...tu[0], alias_email: undefined }).toEqual({ tenant_id: TGG, login_email: realEmail.toLowerCase(), alias_email: undefined, disabled_at: null });
      // formato de alias de la ONG, con un uuid aleatorio (no el id de Auth: no se puede adivinar)
      expect(isAlias(alias)).toBe(true);
      expect(alias.endsWith(buildAlias(TGG, id).split("@")[1])).toBe(true);
      expect(alias).not.toContain(id);
      const { rows: u } = await db.query(
        `select email, encrypted_password, raw_user_meta_data ->> 'email' as meta_email,
                email_change, email_change_token_new, email_change_token_current
           from auth.users where id = $1`,
        [id],
      );
      expect(u[0].email).toBe(alias);
      expect(u[0].meta_email).toBe(alias);
      expect([u[0].email_change, u[0].email_change_token_new, u[0].email_change_token_current]).toEqual(["", "", ""]);
      expect(u[0].encrypted_password).toBe(before.encrypted_password);
      const { rows: idn } = await db.query(
        "select provider_id, identity_data ->> 'email' as email from auth.identities where user_id = $1 and provider = 'email'",
        [id],
      );
      // provider_id sigue siendo el id del usuario (GoTrue lo busca así); solo cambia el email de identity_data
      expect(idn).toEqual([{ provider_id: id, email: alias }]);

      // el usuario sin perfil sigue igual
      const { rows: o } = await db.query(
        "select u.email, (select count(*)::int from public.tenant_users where auth_user_id = u.id) as n from auth.users u where id = $1",
        [orphanId],
      );
      expect(o).toEqual([{ email: "iso-z-identity-orphan@isolation.invalid", n: 0 }]);

      // idempotente
      expect((await db.query("select public.backfill_tenant_users() as n")).rows[0].n).toBe(0);

      const ok = await anonClient().auth.signInWithPassword({ email: alias, password: PASS });
      expect(ok.error).toBeNull();
      expect(ok.data.user?.id).toBe(id);
      const old = await anonClient().auth.signInWithPassword({ email: realEmail, password: PASS });
      expect(old.error).not.toBeNull();
    } finally {
      await dropBackfill();
      await admin.auth.admin.deleteUser(id);
      await admin.auth.admin.deleteUser(orphanId);
    }
  });

  test("usuario previo con perfil desactivado: su fila de tenant_users nace con disabled_at", async () => {
    const { data, error } = await admin.auth.admin.createUser({
      email: "iso-legacy-off@isolation.invalid",
      password: PASS,
      email_confirm: true,
      app_metadata: { tenant_id: TGG },
    });
    if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
    const id = data.user.id;
    try {
      await db.query("update public.profiles set active = false where id = $1", [id]);
      await createBackfill();
      await db.query("select public.backfill_tenant_users()");
      const { rows } = await db.query("select disabled_at is not null as off from public.tenant_users where auth_user_id = $1", [id]);
      expect(rows).toEqual([{ off: true }]);
    } finally {
      await dropBackfill();
      await admin.auth.admin.deleteUser(id);
    }
  });

  test("mientras existe, backfill_tenant_users no la ejecutan authenticated, anon ni tenant_service", async () => {
    for (const role of ["anon", "authenticated", "tenant_service"]) {
      await inTx(async () => {
        await createBackfill();
        await db.query(`set local role ${role}`);
        expect(await pgCode(db.query("select public.backfill_tenant_users()")), role).toBe("42501");
      });
    }
  });
});

describe("con las ONG de prueba sembradas", () => {
  let seeded: Seeded;
  const uid = (k: "A" | "B" | "C", r: (typeof ROLE_KEYS)[number]) => seeded.users[`${k}:${r}`].id;
  const addTenantUser = (k: "A" | "B" | "C", r: (typeof ROLE_KEYS)[number], loginEmail: string) =>
    db.query("insert into public.tenant_users (auth_user_id, tenant_id, login_email, alias_email) values ($1, $2, $3, $4)", [
      uid(k, r),
      TENANTS[k].id,
      loginEmail,
      buildAlias(TENANTS[k].id, uid(k, r)),
    ]);

  beforeAll(async () => {
    seeded = await seedTenants();
    // una fila de tenant_users por usuario sembrado (el catálogo ya trae la del presidente)
    for (const k of TENANT_KEYS) {
      for (const r of ROLE_KEYS) {
        const { rows } = await db.query("select 1 from public.tenant_users where auth_user_id = $1", [uid(k, r)]);
        if (!rows.length) await addTenantUser(k, r, seedEmail(k, r));
      }
    }
  }, 120_000);

  describe("(b) unicidad de login_email por ONG", () => {
    test("el mismo login_email en dos ONG convive; repetido en la misma ONG falla con 23505", async () => {
      await inTx(async () => {
        await db.query("delete from public.tenant_users where auth_user_id = any($1)", [[uid("A", "paciente"), uid("B", "paciente"), uid("A", "medico")]]);
        await addTenantUser("A", "paciente", "mismo@ong.test");
        await addTenantUser("B", "paciente", "mismo@ong.test");
        await db.query("savepoint s");
        expect(await pgCode(addTenantUser("A", "medico", "mismo@ong.test"))).toBe("23505");
        await db.query("rollback to savepoint s");
      });
    });

    test("alias_email es único en toda la base", async () => {
      await inTx(async () => {
        await db.query("delete from public.tenant_users where auth_user_id = $1", [uid("A", "medico")]);
        const taken = (await db.query("select alias_email from public.tenant_users where auth_user_id = $1", [uid("B", "medico")])).rows[0].alias_email;
        expect(
          await pgCode(
            db.query("insert into public.tenant_users (auth_user_id, tenant_id, login_email, alias_email) values ($1, $2, 'x@ong.test', $3)", [
              uid("A", "medico"),
              TENANTS.A.id,
              taken,
            ]),
          ),
        ).toBe("23505");
      });
    });
  });

  describe("(c) tablas de plataforma", () => {
    test.each(PLATFORM_ONLY)("anon, authenticated y tenant_service no leen %s", async (table) => {
      for (const role of ["anon", "authenticated", "tenant_service"]) {
        await inTx(async () => {
          await db.query(`set local role ${role}`);
          expect(await pgCode(db.query(`select * from public.${table}`)), `${role} ${table}`).toBe("42501");
        });
      }
    });

    test.each(PLATFORM_ONLY)("por la API REST, %s se rechaza para el presidente y para tenant_service", async (table) => {
      for (const api of [asUser(seeded, "A", "presidente"), restAs(signTenantServiceJwt(TENANTS.A.id, 600)), restAs(null)]) {
        const r = await api.select(table);
        expect([401, 403], `${table} ${r.status} ${r.error}`).toContain(r.status);
      }
    });

    test("RLS habilitada y forzada en las tablas de identidad", async () => {
      const { rows } = await db.query(
        "select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname = any($1) order by 1",
        [[...PLATFORM_ONLY, "tenant_users"]],
      );
      expect(rows).toHaveLength(4);
      for (const r of rows) expect([r.relname, r.relrowsecurity, r.relforcerowsecurity]).toEqual([r.relname, true, true]);
    });

    test("platform_admins: role restringido a owner, support, readonly", async () => {
      await inTx(async () => {
        expect(await pgCode(db.query("insert into public.platform_admins (auth_user_id, role) values ($1, 'god')", [uid("A", "paciente")]))).toBe("23514");
      });
    });

    test("password_resets: kind restringido y token_hash único", async () => {
      await inTx(async () => {
        const ins = (kind: string, hash: string) =>
          db.query(
            "insert into public.password_resets (tenant_id, auth_user_id, kind, token_hash, expires_at) values ($1, $2, $3, $4, now() + interval '1 hour')",
            [TENANTS.A.id, uid("A", "paciente"), kind, hash],
          );
        await ins("invite", "h1");
        await db.query("savepoint s");
        expect(await pgCode(ins("reset", "h1"))).toBe("23505");
        await db.query("rollback to savepoint s");
        expect(await pgCode(ins("otro", "h2"))).toBe("23514");
      });
    });
  });

  describe("(d) tenant_users aislada por ONG", () => {
    test("cada actor lee solo su ONG: el presidente ve las filas de su ONG; el resto de los roles, ninguna", async () => {
      const fails: string[] = [];
      for (const k of TENANT_KEYS) {
        for (const r of ROLE_KEYS) {
          const res = await asUser(seeded, k, r).select("tenant_users", "select=auth_user_id,tenant_id,login_email");
          const tenants = new Set((res.rows as { tenant_id: string }[]).map((x) => x.tenant_id));
          // C está suspendida: nadie de C lee nada
          const expectRows = r === "presidente" && k !== "C";
          if (res.status !== 200) fails.push(`${k}:${r} status ${res.status} ${res.error}`);
          if (expectRows && (res.rows.length !== ROLE_KEYS.length || [...tenants].some((t) => t !== TENANTS[k].id))) {
            fails.push(`${k}:${r} esperaba ${ROLE_KEYS.length} filas de su ONG, vio ${res.rows.length} (${[...tenants]})`);
          }
          if (!expectRows && res.rows.length) fails.push(`${k}:${r} no debería ver filas, vio ${res.rows.length}`);
          for (const other of TENANT_KEYS.filter((x) => x !== k)) {
            const byId = await asUser(seeded, k, r).select("tenant_users", `auth_user_id=eq.${uid(other, "presidente")}`);
            if (byId.rows.length) fails.push(`${k}:${r} ve la fila del presidente de ${other}`);
          }
        }
      }
      expect(fails, fails.join("\n")).toEqual([]);
    });

    test("nadie de la ONG escribe tenant_users por la API (ni el presidente)", async () => {
      const fails: string[] = [];
      for (const r of ROLE_KEYS) {
        const api = asUser(seeded, "A", r);
        const up = await api.update("tenant_users", `auth_user_id=eq.${uid("A", "paciente")}`, { login_email: "otro@ong.test" });
        if (up.rows.length) fails.push(`${r} actualizó`);
        const del = await api.remove("tenant_users", `auth_user_id=eq.${uid("A", "paciente")}`);
        if (del.rows.length) fails.push(`${r} borró`);
      }
      const { rows } = await db.query("select login_email from public.tenant_users where auth_user_id = $1", [uid("A", "paciente")]);
      expect(rows).toEqual([{ login_email: seedEmail("A", "paciente") }]);
      expect(fails).toEqual([]);
    });

    // 0040: tenant_users la usa solo el cliente de plataforma (identity/*), nunca getTenantDb → tenant_service no la toca.
    test("tenant_service no lee ni escribe tenant_users", async () => {
      const api = restAs(signTenantServiceJwt(TENANTS.A.id, 600));
      const sel = await api.select("tenant_users", "select=tenant_id");
      expect(sel.status).toBe(403);
      expect(sel.error ?? "").toMatch(/permission denied/);
      const up = await api.update("tenant_users", `auth_user_id=eq.${uid("A", "paciente")}`, { login_email: "otro@ong.test" });
      expect(up.rows.length).toBe(0);
      expect(up.error ?? "").toMatch(/permission denied/);
      const { rows } = await db.query("select login_email from public.tenant_users where auth_user_id = $1", [uid("A", "paciente")]);
      expect(rows).toEqual([{ login_email: seedEmail("A", "paciente") }]);
    });
  });

  describe("último presidente por ONG (Task 7)", () => {
    /** Error de Postgres (código y mensaje) que lanza `p`, o null si no falla. */
    const pgError = async (p: Promise<unknown>) => {
      try {
        await p;
        return null;
      } catch (e) {
        return { code: (e as { code?: string }).code, message: (e as Error).message };
      }
    };

    test("desactivar, degradar o borrar al único presidente de A falla aunque B tenga presidentes", async () => {
      const presA = uid("A", "presidente");
      const presB = uid("B", "presidente");
      // B tiene un presidente activo (y otro más, para que no quede duda de que B no salva a A)
      await inTx(async () => {
        const { rows } = await db.query(
          "select tenant_id, count(*)::int as n from public.profiles where role = 'presidente' and active and tenant_id = any($1) group by tenant_id",
          [[TENANTS.A.id, TENANTS.B.id]],
        );
        expect(Object.fromEntries(rows.map((r) => [r.tenant_id, r.n]))).toEqual({ [TENANTS.A.id]: 1, [TENANTS.B.id]: 1 });
      });
      const attempts = [
        "update public.profiles set active = false where id = $1",
        "update public.profiles set role = 'administracion' where id = $1",
        "delete from public.profiles where id = $1",
        // borrar el usuario de Auth (lo que hace deleteTenantUser) borra el perfil en cascada: también falla
        "delete from auth.users where id = $1",
      ];
      for (const sql of attempts) {
        const err = await inTx(async () => {
          await db.query("update public.profiles set role = 'presidente', active = true where id = $1", [uid("B", "administracion")]);
          return pgError(db.query(sql, [presA]));
        });
        expect(err, sql).toMatchObject({ code: "P0001", message: "ultimo_presidente" });
      }
      // en B, con dos presidentes, sí se puede degradar a uno
      const okB = await inTx(async () => {
        await db.query("update public.profiles set role = 'presidente', active = true where id = $1", [uid("B", "administracion")]);
        return pgError(db.query("update public.profiles set active = false where id = $1", [presB]));
      });
      expect(okB).toBeNull();
    });
  });

  describe("(e) login_email en minúsculas", () => {
    test("un login_email con mayúsculas viola el check (23514)", async () => {
      await inTx(async () => {
        await db.query("delete from public.tenant_users where auth_user_id = $1", [uid("A", "paciente")]);
        expect(await pgCode(addTenantUser("A", "paciente", "Mayus@Ong.test"))).toBe("23514");
      });
    });
  });

  describe("tenant_user_for_login", () => {
    test("service_role recibe el alias de la ONG pedida; con otra ONG o email desconocido, null", async () => {
      const svc = serviceRest();
      const ok = await svc.rpc("tenant_user_for_login", { p_tenant: TENANTS.A.id, p_email: seedEmail("A", "medico") });
      expect(ok.status).toBe(200);
      expect(ok.rows).toEqual([buildAlias(TENANTS.A.id, uid("A", "medico"))]);
      const other = await svc.rpc("tenant_user_for_login", { p_tenant: TENANTS.B.id, p_email: seedEmail("A", "medico") });
      // null escalar: el cliente de prueba lo devuelve como lista vacía
      expect([other.status, other.rows]).toEqual([200, []]);
      const none = await svc.rpc("tenant_user_for_login", { p_tenant: TENANTS.A.id, p_email: "nadie@ong.test" });
      expect([none.status, none.rows]).toEqual([200, []]);
    });

    test("un usuario desactivado (disabled_at) no devuelve alias", async () => {
      await inTx(async () => {
        await db.query("update public.tenant_users set disabled_at = now() where auth_user_id = $1", [uid("A", "medico")]);
        const { rows } = await db.query("select public.tenant_user_for_login($1, $2) as a", [TENANTS.A.id, seedEmail("A", "medico")]);
        expect(rows[0].a).toBeNull();
      });
    });

    test("authenticated, anon y tenant_service no la ejecutan", async () => {
      for (const role of ["anon", "authenticated", "tenant_service"]) {
        await inTx(async () => {
          await db.query(`set local role ${role}`);
          expect(await pgCode(db.query("select public.tenant_user_for_login($1, $2)", [TENANTS.A.id, "x@y.z"])), role).toBe("42501");
        });
      }
      const r = await asUser(seeded, "A", "presidente").rpc("tenant_user_for_login", { p_tenant: TENANTS.A.id, p_email: seedEmail("A", "medico") });
      expect([401, 403, 404]).toContain(r.status);
    });
  });

  describe("login_throttle_hit y login_throttle_locked_until", () => {
    test("cuenta fallos por (ONG, email, IP): el 5.º bloquea; otra IP u otra ONG no se ve afectada", async () => {
      await inTx(async () => {
        const hit = async (tenant: string, email: string, ip: string) =>
          (await db.query("select public.login_throttle_hit($1, $2, $3::inet) as t", [tenant, email, ip])).rows[0].t as Date | null;
        for (let i = 0; i < 4; i++) expect(await hit(TENANTS.A.id, "x@ong.test", "10.0.0.1"), `fallo ${i + 1}`).toBeNull();
        const locked = await hit(TENANTS.A.id, "x@ong.test", "10.0.0.1");
        expect(locked).toBeInstanceOf(Date);
        expect(locked!.getTime()).toBeGreaterThan(Date.now());
        expect(await hit(TENANTS.A.id, "x@ong.test", "10.0.0.2")).toBeNull();
        expect(await hit(TENANTS.B.id, "x@ong.test", "10.0.0.1")).toBeNull();
        const { rows } = await db.query("select failures from public.login_throttle where tenant_id = $1 and login_email = 'x@ong.test' and ip = '10.0.0.1'", [
          TENANTS.A.id,
        ]);
        expect(rows).toEqual([{ failures: 5 }]);
      });
    });

    const hit = async (tenant: string, email: string, ip: string) =>
      (await db.query("select public.login_throttle_hit($1, $2, $3::inet) as t", [tenant, email, ip])).rows[0].t as Date | null;
    const lockedUntil = async (tenant: string, email: string, ip: string) =>
      (await db.query("select public.login_throttle_locked_until($1, $2, $3::inet) as t", [tenant, email, ip])).rows[0].t as Date | null;
    /** Minutos que faltan hasta `d` (redondeado). */
    const minsLeft = (d: Date | null) => (d === null ? null : Math.round((d.getTime() - Date.now()) / 60_000));
    const setRow = (tenant: string, email: string, ip: string, set: string) =>
      db.query(`update public.login_throttle set ${set} where tenant_id = $1 and login_email = $2 and ip = $3::inet`, [tenant, email, ip]);

    test("login_throttle_locked_until refleja el bloqueo propio antes del próximo intento", async () => {
      await inTx(async () => {
        expect(await lockedUntil(TENANTS.A.id, "y@ong.test", "10.1.0.1")).toBeNull();
        for (let i = 0; i < 4; i++) await hit(TENANTS.A.id, "y@ong.test", "10.1.0.1");
        expect(await lockedUntil(TENANTS.A.id, "y@ong.test", "10.1.0.1")).toBeNull();
        const locked = await hit(TENANTS.A.id, "Y@Ong.Test", "10.1.0.1");
        expect(minsLeft(locked)).toBe(15);
        expect((await lockedUntil(TENANTS.A.id, "y@ong.test", "10.1.0.1"))?.getTime()).toBe(locked!.getTime());
      });
    });

    test("backoff ×2: el 6.º fallo, con el bloqueo anterior ya vencido, bloquea 30 min; el 7.º, 1 h", async () => {
      await inTx(async () => {
        for (let i = 0; i < 5; i++) await hit(TENANTS.A.id, "b@ong.test", "10.2.0.1");
        // el bloqueo de 15 min venció hace 1 min (se corre el reloj de la fila hacia atrás)
        await setRow(TENANTS.A.id, "b@ong.test", "10.2.0.1", "window_start = now() - interval '20 minutes', locked_until = now() - interval '1 minute'");
        expect(await lockedUntil(TENANTS.A.id, "b@ong.test", "10.2.0.1")).toBeNull();
        expect(minsLeft(await hit(TENANTS.A.id, "b@ong.test", "10.2.0.1"))).toBe(30);
        await setRow(TENANTS.A.id, "b@ong.test", "10.2.0.1", "locked_until = now() - interval '1 minute'");
        expect(minsLeft(await hit(TENANTS.A.id, "b@ong.test", "10.2.0.1"))).toBe(60);
      });
    });

    test("tope de 24 h", async () => {
      await inTx(async () => {
        await hit(TENANTS.A.id, "c@ong.test", "10.3.0.1");
        await setRow(TENANTS.A.id, "c@ong.test", "10.3.0.1", "failures = 40, locked_until = now() - interval '1 minute'");
        expect(minsLeft(await hit(TENANTS.A.id, "c@ong.test", "10.3.0.1"))).toBe(24 * 60);
      });
    });

    test("con la ventana vencida y sin bloqueo, la cuenta vuelve a empezar", async () => {
      await inTx(async () => {
        for (let i = 0; i < 4; i++) await hit(TENANTS.A.id, "d@ong.test", "10.4.0.1");
        await setRow(TENANTS.A.id, "d@ong.test", "10.4.0.1", "window_start = now() - interval '16 minutes'");
        expect(await hit(TENANTS.A.id, "d@ong.test", "10.4.0.1")).toBeNull();
        const { rows } = await db.query("select failures from public.login_throttle where tenant_id = $1 and login_email = 'd@ong.test'", [TENANTS.A.id]);
        expect(rows).toEqual([{ failures: 1 }]);
      });
    });

    test("un bloqueo vencido hace más de 24 h también reinicia la cuenta", async () => {
      await inTx(async () => {
        for (let i = 0; i < 5; i++) await hit(TENANTS.A.id, "e@ong.test", "10.5.0.1");
        await setRow(TENANTS.A.id, "e@ong.test", "10.5.0.1", "window_start = now() - interval '2 days', locked_until = now() - interval '25 hours'");
        expect(await hit(TENANTS.A.id, "e@ong.test", "10.5.0.1")).toBeNull();
      });
    });

    test("20 fallos de una IP con emails distintos bloquean la IP 15 min, también para un email nuevo; otra IP u otra ONG no", async () => {
      await inTx(async () => {
        const ip = "10.6.0.1";
        for (let i = 1; i <= 19; i++) expect(await hit(TENANTS.A.id, `spray${i}@ong.test`, ip), `fallo ${i}`).toBeNull();
        expect(minsLeft(await hit(TENANTS.A.id, "spray20@ong.test", ip))).toBe(15);
        // un email que nunca falló, desde esa IP, ya está bloqueado ANTES de intentar
        expect(minsLeft(await lockedUntil(TENANTS.A.id, "nuevo@ong.test", ip))).toBe(15);
        // ningún email individual llegó a 5 fallos: el bloqueo es solo el de la IP
        const { rows } = await db.query("select count(*)::int n from public.login_throttle where tenant_id = $1 and ip = $2::inet and login_email <> '*' and locked_until is not null", [
          TENANTS.A.id,
          ip,
        ]);
        expect(rows[0].n).toBe(0);
        expect(await lockedUntil(TENANTS.A.id, "nuevo@ong.test", "10.6.0.2")).toBeNull();
        expect(await lockedUntil(TENANTS.B.id, "nuevo@ong.test", ip)).toBeNull();
        expect(await hit(TENANTS.B.id, "spray1@ong.test", ip)).toBeNull();
      });
    });

    test("la ventana por IP es fija: fallos de hace más de 15 min no suman", async () => {
      await inTx(async () => {
        const ip = "10.7.0.1";
        for (let i = 1; i <= 19; i++) await hit(TENANTS.A.id, `old${i}@ong.test`, ip);
        await setRow(TENANTS.A.id, "*", ip, "window_start = now() - interval '16 minutes'");
        expect(await hit(TENANTS.A.id, "old20@ong.test", ip)).toBeNull();
        const { rows } = await db.query("select failures from public.login_throttle where tenant_id = $1 and login_email = '*' and ip = $2::inet", [TENANTS.A.id, ip]);
        expect(rows).toEqual([{ failures: 1 }]);
      });
    });

    test("el email se guarda en minúsculas", async () => {
      await inTx(async () => {
        await db.query("select public.login_throttle_hit($1, 'MAYUS@Ong.Test', '10.0.0.9'::inet)", [TENANTS.A.id]);
        const { rows } = await db.query("select login_email from public.login_throttle where tenant_id = $1 and ip = '10.0.0.9' and login_email <> '*'", [
          TENANTS.A.id,
        ]);
        expect(rows).toEqual([{ login_email: "mayus@ong.test" }]);
      });
    });

    test.each(["login_throttle_hit", "login_throttle_locked_until"])("solo service_role ejecuta %s", async (fn) => {
      const call = () => db.query(`select public.${fn}($1, 'x@y.z', '10.0.0.1'::inet)`, [TENANTS.A.id]);
      for (const role of ["anon", "authenticated", "tenant_service"]) {
        await inTx(async () => {
          await db.query(`set local role ${role}`);
          expect(await pgCode(call()), role).toBe("42501");
        });
      }
      await inTx(async () => {
        await db.query("set local role service_role");
        expect(await pgCode(call())).toBeNull();
      });
    });
  });

  // Task 8: enlaces de un solo uso (password_resets) contra la base real.
  describe("mfa_throttle_hit y mfa_throttle_locked_until (0042): TOTP del superadmin", () => {
    const U = "11111111-2222-4333-8444-555555555555";
    const U2 = "11111111-2222-4333-8444-666666666666";
    const hit = async (user: string, ip: string) =>
      (await db.query("select public.mfa_throttle_hit($1, $2::inet) as t", [user, ip])).rows[0].t as Date | null;
    const lockedUntil = async (user: string, ip: string) =>
      (await db.query("select public.mfa_throttle_locked_until($1, $2::inet) as t", [user, ip])).rows[0].t as Date | null;
    const minsLeft = (d: Date | null) => Math.round((new Date(d!).getTime() - Date.now()) / 60_000);

    test("5 códigos fallidos por (usuario, IP) bloquean 15 min; otra IP u otro usuario no", async () => {
      await inTx(async () => {
        for (let i = 0; i < 4; i++) expect(await hit(U, "10.9.0.1"), `fallo ${i + 1}`).toBeNull();
        expect(minsLeft(await hit(U, "10.9.0.1"))).toBe(15);
        expect(await lockedUntil(U, "10.9.0.1")).not.toBeNull();
        expect(await lockedUntil(U, "10.9.0.2")).toBeNull();
        expect(await lockedUntil(U2, "10.9.0.1")).toBeNull();
      });
    });

    test("backoff ×2: con el bloqueo vencido, el 6.º fallo bloquea 30 min", async () => {
      await inTx(async () => {
        for (let i = 0; i < 5; i++) await hit(U, "10.9.1.1");
        await db.query(
          "update public.login_throttle set locked_until = now() - interval '1 minute' where login_email = $1 and ip = '10.9.1.1'",
          [`mfa:${U}`],
        );
        expect(minsLeft(await hit(U, "10.9.1.1"))).toBe(30);
      });
    });

    test("20 fallos del mismo usuario desde IP distintas bloquean al usuario 15 min en cualquier IP", async () => {
      await inTx(async () => {
        for (let i = 1; i <= 19; i++) expect(await hit(U, `10.8.0.${i}`), `fallo ${i}`).toBeNull();
        expect(minsLeft(await hit(U, "10.8.0.20"))).toBe(15);
        expect(minsLeft(await lockedUntil(U, "10.8.9.9"))).toBe(15);
        expect(await lockedUntil(U2, "10.8.9.9")).toBeNull();
      });
    });

    test("no se mezcla con el login por contraseña: ni la fila '*' de la IP ni el bloqueo de email", async () => {
      await inTx(async () => {
        for (let i = 0; i < 25; i++) await hit(U, "10.7.0.1");
        // el login de `_platform` desde esa IP sigue libre
        const { rows } = await db.query("select public.login_throttle_locked_until($1, 'root@plataforma.test', '10.7.0.1'::inet) as t", [PLATFORM_TENANT]);
        expect(rows[0].t).toBeNull();
        const star = await db.query("select count(*)::int as n from public.login_throttle where login_email = '*' and ip = '10.7.0.1'");
        expect(star.rows[0].n).toBe(0);
        // y al revés: 20 logins fallidos desde la IP no bloquean el TOTP de nadie
        for (let i = 1; i <= 20; i++) await db.query("select public.login_throttle_hit($1, $2, '10.7.0.2'::inet)", [PLATFORM_TENANT, `x${i}@p.test`]);
        expect(await lockedUntil(U2, "10.7.0.2")).toBeNull();
        // las filas son de `_platform` con clave mfa:<usuario>
        const keys = await db.query("select distinct tenant_id, login_email from public.login_throttle where login_email like 'mfa:%'");
        expect(keys.rows.every((r) => r.tenant_id === PLATFORM_TENANT && r.login_email.startsWith(`mfa:${U}`))).toBe(true);
      });
    });

    test("authenticated, anon y tenant_service no las ejecutan", async () => {
      for (const role of ["authenticated", "anon", "tenant_service"]) {
        await inTx(async () => {
          await db.query(`set local role ${role}`);
          expect(await pgCode(db.query("select public.mfa_throttle_hit($1, '10.0.0.1'::inet)", [U])), role).toBe("42501");
        });
        await inTx(async () => {
          await db.query(`set local role ${role}`);
          expect(await pgCode(db.query("select public.mfa_throttle_locked_until($1, '10.0.0.1'::inet)", [U])), role).toBe("42501");
        });
      }
    });
  });

  describe("password_resets: consumo atómico y aislamiento por ONG", () => {
    type ResetModule = typeof import("@/lib/identity/reset");
    let reset: ResetModule;
    const reqTenant = { id: TENANTS.A.id as string };
    let db2: Client;

    beforeAll(async () => {
      const env = localEnv();
      process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
      process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
      // reset.ts lee `profiles` por getTenantDb: plan A por defecto en local, plan B con TENANT_DB_MODE=filter
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.ANON_KEY;
      process.env.SUPABASE_JWT_SECRET = env.JWT_SECRET;
      process.env.TENANT_DB_MODE = process.env.TENANT_DB_MODE === "filter" ? "filter" : "jwt";
      vi.doMock("server-only", () => ({}));
      // ONG del pedido (Host firmado): consumeToken solo acepta tokens de esa ONG (Task 23).
      vi.doMock("@/lib/tenant/current", () => ({ getTenant: async () => ({ id: reqTenant.id, slug: "x", name: "X", host: "x.localhost" }) }));
      reset = await import("@/lib/identity/reset");
      db2 = await getDb();
    });
    afterAll(async () => {
      await db2.end();
    });

    /** Usuario propio de la ONG A (Auth con alias + tenant_users + perfil activo). Se borra al final. */
    async function withUser(fn: (id: string, alias: string) => Promise<void>) {
      const { data, error } = await admin.auth.admin.createUser({
        email: `iso-reset-${Date.now()}@isolation.invalid`,
        password: PASS,
        email_confirm: true,
        app_metadata: { tenant_id: TENANTS.A.id },
      });
      if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
      const id = data.user.id;
      const alias = buildAlias(TENANTS.A.id, id);
      try {
        await admin.auth.admin.updateUserById(id, { email: alias, email_confirm: true });
        await db.query("insert into public.tenant_users (auth_user_id, tenant_id, login_email, alias_email) values ($1, $2, $3, $4)", [
          id,
          TENANTS.A.id,
          `iso-reset-${id.slice(0, 8)}@ong.test`,
          alias,
        ]);
        await db.query("update public.profiles set tenant_id = $2, active = true where id = $1", [id, TENANTS.A.id]);
        await fn(id, alias);
      } finally {
        await admin.auth.admin.deleteUser(id);
      }
    }

    /** Guarda un enlace (solo el hash) y devuelve el token. */
    async function insertToken(userId: string, tenantId = TENANTS.A.id, expiresSql = "now() + interval '1 hour'") {
      const token = randomBytes(32).toString("base64url");
      await db.query(
        `insert into public.password_resets (tenant_id, auth_user_id, kind, token_hash, expires_at) values ($1, $2, 'reset', $3, ${expiresSql})`,
        [tenantId, userId, hashToken(token)],
      );
      return token;
    }

    test("(a) dos `update … returning` concurrentes sobre el mismo token: solo uno gana", async () => {
      await withUser(async (id) => {
        const token = await insertToken(id);
        const consume = (c: Client) =>
          c.query(
            "update public.password_resets set used_at = now() where token_hash = $1 and used_at is null and expires_at > now() returning id",
            [hashToken(token)],
          );
        // El primero toma el lock de la fila; el segundo espera, y al confirmar el primero ya no cumple el where.
        await db.query("begin");
        const first = await consume(db);
        const second = consume(db2);
        await db.query("commit");
        expect(first.rowCount).toBe(1);
        expect((await second).rowCount).toBe(0);
      });
    });

    test("consumeToken: de dos consumos simultáneos gana uno, y cambiar la contraseña cierra las sesiones", async () => {
      await withUser(async (id, alias) => {
        const session = await anonClient().auth.signInWithPassword({ email: alias, password: PASS });
        expect(session.error).toBeNull();
        const count = async () =>
          Number((await db.query("select count(*) from auth.sessions where user_id = $1", [id])).rows[0].count);
        expect(await count()).toBe(1);

        const token = await insertToken(id);
        const rs = await Promise.all([reset.consumeToken(token, "Nueva-Clave-Uno-123"), reset.consumeToken(token, "Nueva-Clave-Dos-456")]);
        expect(rs.filter((r) => r.ok)).toHaveLength(1);
        expect(rs.filter((r) => !r.ok)).toEqual([{ ok: false, error: "invalido" }]);

        expect(await count()).toBe(0);
        const refresh = await anonClient().auth.refreshSession({ refresh_token: session.data.session!.refresh_token });
        expect(refresh.error).not.toBeNull();
        expect((await anonClient().auth.signInWithPassword({ email: alias, password: PASS })).error).not.toBeNull();
      });
    });

    test("consumeToken: un token vencido responde `vencido` y no cambia la contraseña", async () => {
      await withUser(async (id, alias) => {
        const token = await insertToken(id, TENANTS.A.id, "now() - interval '1 minute'");
        await expect(reset.consumeToken(token, "Nueva-Clave-Uno-123")).resolves.toEqual({ ok: false, error: "vencido" });
        expect((await anonClient().auth.signInWithPassword({ email: alias, password: PASS })).error).toBeNull();
      });
    });

    test("(b) un token de la ONG A no puede apuntar a un usuario de la ONG B (FK a tenant_users)", async () => {
      await inTx(async () => {
        const code = await pgCode(
          db.query(
            "insert into public.password_resets (tenant_id, auth_user_id, kind, token_hash, expires_at) values ($1, $2, 'reset', 'x-cross', now() + interval '1 hour')",
            [TENANTS.A.id, uid("B", "medico")],
          ),
        );
        expect(code).toBe("23503");
      });
    });

    test("(b) si el usuario deja de pertenecer a la ONG del token, el token desaparece y consumeToken responde `invalido`", async () => {
      await withUser(async (id, alias) => {
        const token = await insertToken(id);
        await db.query("delete from public.tenant_users where tenant_id = $1 and auth_user_id = $2", [TENANTS.A.id, id]);
        const { rows } = await db.query("select count(*) from public.password_resets where token_hash = $1", [hashToken(token)]);
        expect(Number(rows[0].count)).toBe(0);
        await expect(reset.consumeToken(token, "Nueva-Clave-Uno-123")).resolves.toEqual({ ok: false, error: "invalido" });
        expect((await anonClient().auth.signInWithPassword({ email: alias, password: PASS })).error).toBeNull();
      });
    });

    test("consumeToken: un token de A usado desde el host de B o de la plataforma no sirve y sigue vivo", async () => {
      await withUser(async (id, alias) => {
        const token = await insertToken(id);
        try {
          for (const other of [TENANTS.B.id, PLATFORM_TENANT]) {
            reqTenant.id = other;
            await expect(reset.consumeToken(token, "Nueva-Clave-Uno-123")).resolves.toEqual({ ok: false, error: "invalido" });
          }
        } finally {
          reqTenant.id = TENANTS.A.id;
        }
        const { rows } = await db.query("select used_at from public.password_resets where token_hash = $1", [hashToken(token)]);
        expect(rows[0].used_at).toBeNull();
        expect((await anonClient().auth.signInWithPassword({ email: alias, password: PASS })).error).toBeNull();
      });
    });

    test("recuperar la contraseña del superadmin conserva sus factores TOTP (mismo id y cantidad), cierra sus sesiones y la sesión nueva sigue en aal1", async () => {
      const email = `iso-platform-reset-${Date.now()}@isolation.invalid`;
      const { data, error } = await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true, app_metadata: { tenant_id: PLATFORM_TENANT } });
      if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
      const id = data.user.id;
      try {
        await db.query("insert into public.tenant_users (auth_user_id, tenant_id, login_email, alias_email) values ($1, $2, $3, $4)", [
          id,
          PLATFORM_TENANT,
          `root-${id.slice(0, 8)}@plataforma.test`,
          buildAlias(PLATFORM_TENANT, id),
        ]);
        await db.query("insert into public.platform_admins (auth_user_id, role) values ($1, 'owner')", [id]);

        // factor TOTP verificado (sesión aal2)
        const first = anonClient();
        expect((await first.auth.signInWithPassword({ email, password: PASS })).error).toBeNull();
        const en = await first.auth.mfa.enroll({ factorType: "totp", friendlyName: "iso-reset" });
        if (en.error || !en.data) throw new Error(`enroll: ${en.error?.message}`);
        expect((await first.auth.mfa.challengeAndVerify({ factorId: en.data.id, code: totp(en.data.totp.secret) })).error).toBeNull();
        const factorsOf = async () => (await admin.auth.admin.mfa.listFactors({ userId: id })).data?.factors.map((f) => [f.id, f.status]);
        const before = await factorsOf();
        expect(before).toEqual([[en.data.id, "verified"]]);
        const sessions = async () => Number((await db.query("select count(*) from auth.sessions where user_id = $1", [id])).rows[0].count);
        expect(await sessions()).toBeGreaterThan(0);

        // recuperación por el host de plataforma
        const token = await insertToken(id, PLATFORM_TENANT);
        reqTenant.id = PLATFORM_TENANT;
        try {
          await expect(reset.consumeToken(token, "Nueva-Clave-Root-789")).resolves.toEqual({ ok: true });
        } finally {
          reqTenant.id = TENANTS.A.id;
        }

        // mismos factores, sesiones previas cerradas
        expect(await factorsOf()).toEqual(before);
        expect(await sessions()).toBe(0);

        // la sesión nueva entra con la contraseña nueva pero queda en aal1 (el panel exige aal2)
        const second = anonClient();
        expect((await second.auth.signInWithPassword({ email, password: "Nueva-Clave-Root-789" })).error).toBeNull();
        const aal = (await second.auth.mfa.getAuthenticatorAssuranceLevel()).data;
        expect([aal?.currentLevel, aal?.nextLevel]).toEqual(["aal1", "aal2"]);
        // y con aal1 no puede enrolar un segundo factor ni borrar el que tiene
        const en2 = await second.auth.mfa.enroll({ factorType: "totp", friendlyName: "iso-reset-2" });
        expect(en2.error?.code).toBe("insufficient_aal");
        expect((await second.auth.mfa.unenroll({ factorId: en.data.id })).error?.code).toBe("insufficient_aal");
        expect(await factorsOf()).toEqual(before);
      } finally {
        await admin.auth.admin.deleteUser(id);
      }
    });

    test("consumeToken: usuario con disabled_at responde `invalido` aunque el token sea válido", async () => {
      await withUser(async (id) => {
        const token = await insertToken(id);
        await db.query("update public.tenant_users set disabled_at = now() where auth_user_id = $1", [id]);
        await expect(reset.consumeToken(token, "Nueva-Clave-Uno-123")).resolves.toEqual({ ok: false, error: "invalido" });
        const { rows } = await db.query("select used_at from public.password_resets where token_hash = $1", [hashToken(token)]);
        expect(rows[0].used_at).toBeNull();
      });
    });
  });

  describe("superadmin en _platform (Task 11, migración 0037)", () => {
    /** Corre `fn` como `authenticated` con esos claims, en una transacción que se revierte. */
    const asClaims = <T>(claims: object, fn: () => Promise<T>) =>
      inTx(async () => {
        await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
        await db.query("set local role authenticated");
        return fn();
      });
    const platformClaims = (sub: string) => ({ role: "authenticated", sub, app_metadata: { tenant_id: PLATFORM_TENANT } });

    test("valid_app_tenant rechaza el tenant _platform y sigue aceptando una ONG activa", async () => {
      const v = async (tid: string) =>
        (await db.query("select public.valid_app_tenant(jsonb_build_object('tenant_id', $1::text)) as t", [tid])).rows[0].t;
      expect(await v(PLATFORM_TENANT)).toBeNull();
      expect(await v(TGG)).toBe(TGG);
    });

    test("un usuario creado con app_metadata.tenant_id = _platform NO recibe perfil (ni al crearlo ni al fijar el tenant)", async () => {
      const created = await admin.auth.admin.createUser({
        email: "iso-platform-noprofile@isolation.invalid",
        password: PASS,
        email_confirm: true,
        app_metadata: { tenant_id: PLATFORM_TENANT },
      });
      const later = await admin.auth.admin.createUser({ email: "iso-platform-later@isolation.invalid", password: PASS, email_confirm: true });
      if (created.error || !created.data.user || later.error || !later.data.user) throw new Error("createUser falló");
      try {
        // camino del UPDATE posterior (handle_user_tenant_set)
        const upd = await admin.auth.admin.updateUserById(later.data.user.id, { app_metadata: { tenant_id: PLATFORM_TENANT } });
        expect(upd.error).toBeNull();
        const { rows } = await db.query("select id from public.profiles where id = any($1)", [[created.data.user.id, later.data.user.id]]);
        expect(rows).toEqual([]);
      } finally {
        await admin.auth.admin.deleteUser(created.data.user.id);
        await admin.auth.admin.deleteUser(later.data.user.id);
      }
    });

    test("`authenticated` de una ONG no lee platform_admins aunque tenga filas (SQL y API REST)", async () => {
      await inTx(async () => {
        await db.query("insert into public.platform_admins (auth_user_id, role) values ($1, 'owner')", [uid("A", "paciente")]);
        await db.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ role: "authenticated", sub: uid("A", "presidente"), app_metadata: { tenant_id: TENANTS.A.id } }),
        ]);
        await db.query("set local role authenticated");
        expect(await pgCode(db.query("select * from public.platform_admins"))).toBe("42501");
      });
      const r = await asUser(seeded, "A", "presidente").select("platform_admins");
      expect([401, 403]).toContain(r.status);
    });

    test("con un JWT de _platform, current_tenant_id() es _platform y no ve ninguna fila de las ONG", async () => {
      const fails: string[] = [];
      await asClaims(platformClaims(uid("A", "paciente")), async () => {
        const { rows } = await db.query("select public.current_tenant_id() as t, public.current_app_role() as r");
        expect(rows[0]).toEqual({ t: PLATFORM_TENANT, r: null });
        for (const table of [...SEEDED_TABLES, "tenant_users"]) {
          await db.query("savepoint s");
          try {
            const { rows: c } = await db.query(`select count(*)::int as n from public.${table}`);
            if (c[0].n !== 0) fails.push(`${table}: ${c[0].n} filas`);
          } catch (e) {
            // sin permiso de select también es "no ve nada"
            if ((e as { code?: string }).code !== "42501") fails.push(`${table}: ${(e as Error).message}`);
          }
          await db.query("rollback to savepoint s");
        }
        expect(await pgCode(db.query("select * from public.platform_admins"))).toBe("42501");
      });
      expect(fails, fails.join("\n")).toEqual([]);
    });

    test("TOTP de prueba: vector de RFC 6238 (SHA1, T=59 s)", () => {
      // secreto ASCII "12345678901234567890" en base32; RFC 6238 da 94287082 (8 dígitos) → 287082 con 6
      expect(totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 59_000)).toBe("287082");
    });

    test("con un factor TOTP verificado, una sesión nueva solo con contraseña (aal1) no enrola otro factor ni borra el verificado", async () => {
      const email = "iso-platform-mfa@isolation.invalid";
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password: PASS,
        email_confirm: true,
        app_metadata: { tenant_id: PLATFORM_TENANT },
      });
      if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
      try {
        // 1) primera sesión: enrolar y verificar (queda aal2)
        const first = anonClient();
        expect((await first.auth.signInWithPassword({ email, password: PASS })).error).toBeNull();
        const en = await first.auth.mfa.enroll({ factorType: "totp", friendlyName: "iso-1" });
        if (en.error || !en.data) throw new Error(`enroll: ${en.error?.message}`);
        const ver = await first.auth.mfa.challengeAndVerify({ factorId: en.data.id, code: totp(en.data.totp.secret) });
        expect(ver.error).toBeNull();
        expect((await first.auth.mfa.getAuthenticatorAssuranceLevel()).data?.currentLevel).toBe("aal2");

        // 2) sesión NUEVA solo con contraseña: aal1, con aal2 disponible
        const second = anonClient();
        expect((await second.auth.signInWithPassword({ email, password: PASS })).error).toBeNull();
        const aal = (await second.auth.mfa.getAuthenticatorAssuranceLevel()).data;
        expect([aal?.currentLevel, aal?.nextLevel]).toEqual(["aal1", "aal2"]);

        const en2 = await second.auth.mfa.enroll({ factorType: "totp", friendlyName: "iso-2" });
        expect(en2.error, "aal1 pudo enrolar un segundo factor").not.toBeNull();
        expect(en2.error?.code).toBe("insufficient_aal");
        const un = await second.auth.mfa.unenroll({ factorId: en.data.id });
        expect(un.error, "aal1 pudo borrar el factor verificado").not.toBeNull();
        expect(un.error?.code).toBe("insufficient_aal");

        // el factor verificado sigue ahí y es el único
        const { data: f } = await admin.auth.admin.mfa.listFactors({ userId: data.user.id });
        expect(f?.factors.map((x) => [x.id, x.status])).toEqual([[en.data.id, "verified"]]);
      } finally {
        await admin.auth.admin.deleteUser(data.user.id);
      }
    });

    test("por la API REST, un JWT de _platform no ve filas de las ONG ni de platform_admins", async () => {
      const api = restAs(signJwt(platformClaims(uid("A", "paciente")), 600));
      for (const table of ["contacts", "leads", "profiles", "tenant_users", "members"]) {
        const r = await api.select(table);
        expect(r.rows, table).toEqual([]);
      }
      expect([401, 403]).toContain((await api.select("platform_admins")).status);
    });
  });

  test("la guardia no reporta nada de los objetos nuevos", async () => {
    const keys = (await collectIsolationGaps(db)).map(gapKey);
    const mine = keys.filter((k) =>
      /tenant_users|platform_admins|password_resets|login_throttle|mfa_throttle|tenant_user_for_login|backfill_tenant_users/.test(k),
    );
    expect(mine).toEqual([]);
  });
});
