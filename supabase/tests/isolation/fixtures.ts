import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { getDb } from "./db";
import { localEnv, restAs, type Rest } from "./rest";
import { SEED_ORDER, SEEDED_TABLES, type SeedCtx } from "./seed-catalog";

export type TenantKey = "A" | "B" | "C";
export type RoleKey = "presidente" | "administracion" | "tesoreria" | "medico" | "paciente";

export const TENANT_KEYS: TenantKey[] = ["A", "B", "C"];
export const ROLE_KEYS: RoleKey[] = ["presidente", "administracion", "tesoreria", "medico", "paciente"];

export const TENANTS: Record<TenantKey, { id: string; slug: string; status: "active" | "suspended" }> = {
  A: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", slug: "ong-a", status: "active" },
  B: { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", slug: "ong-b", status: "active" },
  C: { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", slug: "ong-c", status: "suspended" },
};

const TGG_ID = "00000000-0000-4000-8000-000000000001";

/**
 * Deja a TGG como la única ONG no cancelada (era la condición del fallback de ONG única, retirado en 0041; los tests
 * la usan para probar que sin fallback igual falla). Dentro de una transacción que se
 * revierte, alcanza con llamarla; fuera de una transacción, llamar a la función que devuelve (en un finally).
 */
export async function onlyTgg(db: Client): Promise<() => Promise<void>> {
  const { rows } = await db.query<{ id: string; status: string }>("select id, status from public.tenants where id <> $1", [TGG_ID]);
  await db.query("update public.tenants set status = 'cancelled' where id <> $1", [TGG_ID]);
  return async () => {
    for (const r of rows) await db.query("update public.tenants set status = $2 where id = $1", [r.id, r.status]);
  };
}

export type Seeded = {
  users: Record<`${TenantKey}:${RoleKey}`, { id: string; email: string; token: string }>;
  /** ONG → tabla → id de una fila sembrada (vacío para las tablas que aún no tienen tenant_id) */
  rowIds: Record<TenantKey, Record<string, string>>;
};

export const SEED_PASSWORD = "Iso-Test-Pass-2030!";
export const seedEmail = (t: TenantKey, r: RoleKey) => `iso-${t.toLowerCase()}-${r}@isolation.invalid`;

const TENANT_IDS = TENANT_KEYS.map((k) => TENANTS[k].id);

async function tableColumns(db: Client, table: string): Promise<Set<string>> {
  const { rows } = await db.query<{ column_name: string }>(
    "select column_name from information_schema.columns where table_schema='public' and table_name=$1",
    [table],
  );
  return new Set(rows.map((r) => r.column_name));
}

/** Tablas que `seedTenants` siembra: todo el catálogo (desde la Task 4 las unicidades son por ONG). */
export const ACTIVE_SEED_TABLES: ReadonlySet<string> = new Set(SEEDED_TABLES);

/** Inserta las filas del catálogo de una ONG. `tenant_id` solo si la columna existe; con `onlyTenanted` se salta las tablas que aún no la tienen. */
export async function insertCatalog(
  db: Client,
  tenantId: string,
  users: Record<RoleKey, string>,
  opts: { onlyTenanted: boolean; only?: ReadonlySet<string> } = { onlyTenanted: true, only: ACTIVE_SEED_TABLES },
): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  for (const e of SEED_ORDER) ids[e.key ?? e.table] = randomUUID();
  const ctx: SeedCtx = { tenantId, ids, users };
  const rowIds: Record<string, string> = {};
  for (const e of SEED_ORDER) {
    if (opts.only && !opts.only.has(e.table)) continue;
    const cols = await tableColumns(db, e.table);
    const row = e.build(ctx);
    if (cols.has("tenant_id")) row.tenant_id = tenantId;
    // hasta la Task 3 las tablas no tienen tenant_id: sembrarlas mezclaría ONG en filas sin dueño
    else if (opts.onlyTenanted && e.table !== "profiles") continue;
    if (e.table === "profiles") {
      // la fila la creó el trigger handle_new_user con el tenant de app_metadata (tenant_id es inmutable)
      rowIds.profiles = String(row.id);
      continue;
    }
    const keys = Object.keys(row);
    await db.query(
      `insert into public.${e.table} (${keys.map((k) => `"${k}"`).join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")})`,
      keys.map((k) => row[k]),
    );
    // tenant_branding: su clave es la ONG (pk tenant_id)
    if (e.key === undefined) rowIds[e.table] = String(row.id ?? row.key ?? row.auth_user_id ?? row.tenant_id);
  }
  return rowIds;
}

/** Borra todo lo sembrado: filas por tenant_id (si la columna existe), usuarios y filas de tenants. */
export async function cleanupTenants(): Promise<void> {
  const db = await getDb();
  try {
    // Requiere privilegios para `session_replication_role` (el rol postgres del Supabase local los tiene).
    // getDb() conecta como `postgres` al Supabase local (o TEST_DATABASE_URL, que debe ser superusuario).
    await db.query("begin");
    // sin triggers de usuario (inmutabilidad de finanzas, último presidente) ni cascadas: se borra en orden inverso
    await db.query("set local session_replication_role = replica").catch((e) => {
      throw new Error(`cleanupTenants necesita la conexión de superusuario (postgres): ${e instanceof Error ? e.message : e}`);
    });
    for (const t of ["platform_audit_log", "platform_alerts"]) {
      // el log es de solo agregado (el trigger no corre con session_replication_role = replica); sin FK, sus filas quedarían huérfanas
      if ((await db.query("select to_regclass($1) as t", [`public.${t}`])).rows[0].t) {
        await db.query(`delete from public.${t} where tenant_id = any($1::uuid[])`, [TENANT_IDS]);
      }
    }
    for (const e of [...SEED_ORDER].reverse()) {
      if (e.table === "profiles") continue;
      if ((await tableColumns(db, e.table)).has("tenant_id")) {
        await db.query(`delete from public.${e.table} where tenant_id = any($1::uuid[])`, [TENANT_IDS]);
      }
    }
    await db.query("delete from public.business_settings where key like 'seed\\_%'");
    await db.query("delete from public.profiles where id in (select id from auth.users where email like 'iso-%@isolation.invalid')");
    // con las cascadas de FK activas; identities de los usuarios sembrados antes de borrarlos (por si quedaron huérfanas)
    await db.query("set local session_replication_role = origin");
    await db.query(
      "delete from auth.identities where user_id in (select id from auth.users where email like 'iso-%@isolation.invalid')",
    );
    await db.query("delete from auth.users where email like 'iso-%@isolation.invalid'");
    const { rows } = await db.query("select to_regclass('public.tenants') as t");
    if (rows[0].t) {
      await db.query("delete from public.tenant_counters where tenant_id = any($1::uuid[])", [TENANT_IDS]);
      await db.query("delete from public.tenant_domains where tenant_id = any($1::uuid[])", [TENANT_IDS]);
      for (const t of ["tenant_usage_daily", "tenant_limits"]) {
        if ((await db.query("select to_regclass($1) as t", [`public.${t}`])).rows[0].t) {
          await db.query(`delete from public.${t} where tenant_id = any($1::uuid[])`, [TENANT_IDS]);
        }
      }
      if ((await db.query("select to_regclass('public.tenant_integrations') as t")).rows[0].t) {
        await db.query("delete from public.tenant_integrations where tenant_id = any($1::uuid[])", [TENANT_IDS]);
      }
      if ((await db.query("select to_regclass('public.tenant_slug_redirects') as t")).rows[0].t) {
        await db.query("delete from public.tenant_slug_redirects where tenant_id = any($1::uuid[])", [TENANT_IDS]);
      }
      await db.query("delete from public.tenants where id = any($1::uuid[])", [TENANT_IDS]); // nunca la fila de TGG
    }
    await db.query("commit");
  } catch (e) {
    await db.query("rollback").catch(() => {});
    throw e;
  } finally {
    await db.end();
  }
}

async function insertTenantRows(db: Client): Promise<void> {
  const { rows } = await db.query("select to_regclass('public.tenants') as t");
  if (!rows[0].t) return;
  const cols = await tableColumns(db, "tenants");
  for (const k of TENANT_KEYS) {
    const t = TENANTS[k];
    // desde 0032 una ONG suspendida no recibe perfiles nuevos: se siembra en 'provisioning' y se suspende al final
    const status = t.status === "suspended" ? "provisioning" : t.status;
    const row: Record<string, unknown> = { id: t.id, slug: t.slug, name: `ONG ${k}`, status };
    const keys = Object.keys(row).filter((c) => cols.has(c));
    await db.query(
      `insert into public.tenants (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")})`,
      keys.map((c) => row[c]),
    );
  }
}

/** Siembra 3 ONG: 15 usuarios con app_metadata.tenant_id y rol, y las filas del catálogo. Idempotente. */
export async function seedTenants(): Promise<Seeded> {
  await cleanupTenants();
  const env = localEnv();
  const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const db = await getDb();
  const seeded: Seeded = { users: {} as Seeded["users"], rowIds: { A: {}, B: {}, C: {} } };
  try {
    await insertTenantRows(db);
    for (const t of TENANT_KEYS) {
      const byRole = {} as Record<RoleKey, string>;
      for (const r of ROLE_KEYS) {
        const email = seedEmail(t, r);
        const { data, error } = await admin.auth.admin.createUser({
          email,
          password: SEED_PASSWORD,
          email_confirm: true,
          app_metadata: { tenant_id: TENANTS[t].id },
        });
        if (error || !data.user) throw new Error(`createUser ${email}: ${error?.message}`);
        byRole[r] = data.user.id;
        // la fila de profiles la crea el trigger handle_new_user (rol 'paciente'); se fija el rol real
        const upd = await db.query("update public.profiles set role=$1, full_name=$2 where id=$3", [r, `${r} ${t}`, data.user.id]);
        if (upd.rowCount !== 1) throw new Error(`profiles sin fila para ${email}`);
        const anon = createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: s, error: se } = await anon.auth.signInWithPassword({ email, password: SEED_PASSWORD });
        if (se || !s.session) throw new Error(`signIn ${email}: ${se?.message}`);
        seeded.users[`${t}:${r}`] = { id: data.user.id, email, token: s.session.access_token };
      }
      seeded.rowIds[t] = await insertCatalog(db, TENANTS[t].id, byRole);
    }
    if ((await tableColumns(db, "tenants")).has("status")) {
      for (const k of TENANT_KEYS) await db.query("update public.tenants set status = $2 where id = $1", [TENANTS[k].id, TENANTS[k].status]);
    }
  } catch (e) {
    await db.end();
    await cleanupTenants().catch(() => {});
    throw e;
  }
  await db.end();
  return seeded;
}

export function asUser(s: Seeded, t: TenantKey, r: RoleKey): Rest {
  return restAs(s.users[`${t}:${r}`].token);
}

// ─── Superadmins de plataforma reales (Fase 6, Task 9) ───────────────────────────────────────────────────────────

export type PlatformRoleKey = "owner" | "support" | "readonly";
export const PLATFORM_ROLE_KEYS: PlatformRoleKey[] = ["owner", "support", "readonly"];
const PLATFORM_TENANT = "00000000-0000-4000-8000-0000000000ff";

/** Mismo patrón `iso-%@isolation.invalid` que el resto: cleanupTenants los borra (platform_admins cae por cascada). */
export const platformAdminEmail = (r: PlatformRoleKey) => `iso-platform-${r}@isolation.invalid`;

/**
 * Usuario de Auth del tenant técnico `_platform` con fila en platform_admins para el rol dado. Idempotente: si ya existe
 * con ese rol, lo reutiliza (conserva su factor TOTP); si existe con otro rol, lo borra y lo crea de nuevo.
 */
export async function ensurePlatformAdminUser(db: Client, role: PlatformRoleKey): Promise<{ id: string; email: string; fresh: boolean }> {
  const email = platformAdminEmail(role);
  const found = (
    await db.query<{ id: string; role: string | null }>(
      "select u.id, a.role from auth.users u left join public.platform_admins a on a.auth_user_id = u.id where u.email = $1",
      [email],
    )
  ).rows[0];
  if (found && found.role === role) return { id: found.id, email, fresh: false };
  if (found) await db.query("delete from auth.users where id = $1", [found.id]);
  const env = localEnv();
  const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: SEED_PASSWORD,
    email_confirm: true,
    app_metadata: { tenant_id: PLATFORM_TENANT },
  });
  if (error || !data.user) throw new Error(`createUser ${email}: ${error?.message}`);
  await db.query("insert into public.platform_admins (auth_user_id, role) values ($1, $2)", [data.user.id, role]);
  return { id: data.user.id, email, fresh: true };
}
