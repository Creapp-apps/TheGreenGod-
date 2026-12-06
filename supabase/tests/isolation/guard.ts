import { readFileSync } from "node:fs";
import type { Client } from "pg";

// Guardia de completitud de aislamiento multi-tenant (spec §12.2). Consulta el catálogo de la base
// y lista todo lo que todavía no cumple el contrato de aislamiento.
//
// Limitaciones conocidas (declaradas, no ocultas):
// - Storage: la cobertura de un bucket es por coincidencia de texto (id del bucket + foldername); no
//   valida que el prefijo sea la ONG ni mira buckets.public (los públicos se leen sin RLS).
// - Privilegios: no se controlan grants de columna, secuencias ni los de `authenticated` sobre tablas. Sí se controla
//   EXECUTE de funciones de public para `authenticated` y `tenant_service` contra exec.allowlist.json, y los
//   privilegios y políticas de `tenant_service` sobre tablas y vistas de public contra tenant-service-grants.json
//   (USING y WITH CHECK de cada política tienen que ser exactamente la condición de ONG del token).
// - Funciones definer: no se verifica que "verifiquen la ONG" en su cuerpo (spec §12.2), solo parámetros
//   de tenant y search_path. (btree_gist vive en `extensions` desde 0029: sus funciones ya no cuentan en anon_privilege.)

export type GapKind =
  | "no_tenant_id"
  | "rls_not_enabled"
  | "rls_not_forced"
  | "no_isolation_policy"
  | "permissive_open_policy"
  | "definer_no_search_path"
  | "definer_takes_tenant_param"
  | "bucket_no_prefix_policy"
  | "anon_privilege"
  | "view_bypasses_rls"
  | "unexpected_execute"
  | "stale_execute_allowlist"
  | "unexpected_tenant_service_grant"
  | "missing_tenant_service_grant";

export type Gap = { kind: GapKind; object: string };

export const gapKey = (g: Gap): string => `${g.kind}:${g.object}`;

/**
 * Tablas de plataforma (spec §5.1): solo las usan postgres y service_role. Deben tener RLS forzada y ningún grant a
 * anon/authenticated/tenant_service (lo verifican tenancy-core.db.test.ts y, para las de 0035, identity.db.test.ts).
 * password_resets y login_throttle llevan tenant_id como dato, pero no son tablas de la ONG: nadie de la ONG las lee.
 * tenant_slug_redirects (0038) tampoco: la lee el servidor para redirigir slugs viejos (routing.db.test.ts).
 * tenant_integrations (0046) guarda credenciales cifradas de Meta/Mercado Pago por ONG: solo service_role (integrations.db.test.ts).
 * tenant_usage_daily y tenant_limits (0047) son contadores y topes por ONG: solo service_role (usage.db.test.ts).
 * plans, platform_audit_log, platform_alerts, support_access_settings y support_access_grants (0048) son del superadmin: solo
 * service_role (platform-core.db.test.ts). El log y las alertas llevan tenant_id como dato, sin FK.
 */
export const PLATFORM_TABLES: readonly string[] = [
  "tenants",
  "tenant_domains",
  "tenant_counters",
  "platform_admins",
  "password_resets",
  "login_throttle",
  "tenant_slug_redirects",
  "tenant_integrations",
  "tenant_usage_daily",
  "tenant_limits",
  "plans",
  "platform_audit_log",
  "platform_alerts",
  "support_access_settings",
  "support_access_grants",
  // 0057: portal de ingreso (solo service_role, sin políticas)
  "access_portal_config",
  "access_entries",
];

/**
 * Buckets de plataforma (0048): sin política por prefijo de ONG a propósito, porque ningún rol de la ONG los toca (solo
 * service_role, que no pasa por RLS). platform-core.db.test.ts verifica que sean privados y que ningún rol de la ONG vea objetos.
 */
export const PLATFORM_BUCKETS: readonly string[] = ["platform-exports"];

/**
 * Funciones definer con parámetro de tenant aceptadas. tenant_is_active solo devuelve un booleano de estado de la ONG.
 * tenant_user_for_login, login_throttle_hit y login_throttle_locked_until (0035), usage_bump (0047), set_tenant_status y purge_tenant_rows (0048), quota_usage y raise_platform_alert (0049), son de plataforma: solo service_role las ejecuta (identity.db.test.ts
 * lo verifica) y el servidor les pasa la ONG que resolvió del pedido, nunca una que elija el usuario.
 */
export const DEFINER_TENANT_PARAM_ALLOWED: readonly string[] = [
  "tenant_is_active(uuid)",
  "tenant_user_for_login(uuid, text)",
  "login_throttle_hit(uuid, text, inet)",
  "login_throttle_locked_until(uuid, text, inet)",
  "usage_bump(uuid, text, bigint)",
  "set_tenant_status(uuid, text, text, integer)",
  "purge_tenant_rows(uuid)",
  "quota_usage(uuid)",
  "raise_platform_alert(text, text, uuid, text, jsonb)",
];

/** Roles cuyo EXECUTE sobre funciones de public se compara con la lista permitida. */
export const EXEC_ROLES = ["authenticated", "tenant_service"] as const;
export type ExecAllowlist = Record<(typeof EXEC_ROLES)[number], string[]>;
const EXEC_ALLOWLIST_PATH = new URL("./exec.allowlist.json", import.meta.url);

/**
 * Lista permitida (versionada) de funciones de public que cada rol puede ejecutar, como `nombre(tipo,tipo)`.
 * Agrandarla o achicarla exige editar el archivo a mano: la guardia reporta las dos diferencias.
 */
export function loadExecAllowlist(): ExecAllowlist {
  return JSON.parse(readFileSync(EXEC_ALLOWLIST_PATH, "utf8"));
}

/** Funciones de public que `role` puede ejecutar hoy, como `nombre(tipo,tipo)`. */
export async function executableFunctions(db: Client, role: string): Promise<string[]> {
  const { rows } = await db.query<{ sig: string }>(
    `select p.proname || '(' || coalesce((select string_agg(format_type(t.oid, null), ',' order by t.n)
                                          from unnest(p.proargtypes::oid[]) with ordinality as t(oid, n)), '') || ')' as sig
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and has_function_privilege($1, p.oid, 'execute')
     order by 1`,
    [role],
  );
  return rows.map((r) => r.sig);
}

const TS_OPS = ["select", "insert", "update", "delete"] as const;
type TsOp = (typeof TS_OPS)[number];
const TS_GRANTS_PATH = new URL("./tenant-service-grants.json", import.meta.url);

/**
 * Privilegios que necesita tenant_service por tabla (versionado; 0040 se genera desde acá y usage-scan.test.ts
 * lo compara con el código). La guardia exige que la base tenga exactamente esto: ni más ni menos.
 */
export function loadTenantServiceGrants(): Record<string, TsOp[]> {
  return JSON.parse(readFileSync(TS_GRANTS_PATH, "utf8"));
}

/** ¿tenant_service tiene `op` sobre `table` según tenant-service-grants.json (lo que usa el código)? */
export function tenantServiceCan(table: string, op: TsOp): boolean {
  return (loadTenantServiceGrants()[table] ?? []).includes(op);
}

type PolicyRow = { tablename: string; policyname: string; permissive: string; cmd: string; roles: string[]; qual: string | null; with_check: string | null };

const norm = (e: string | null) => (e ?? "").replace(/[\s()]/g, "").toLowerCase();
const isTrivial = (e: string | null) => e === null || /^(true|1=1|(select)?auth\.uid(asuid)?isnotnull)$/.test(norm(e));
/** Exactamente `tenant_id = (select current_tenant_id())`: la condición de ONG del token que escribe el generador de 0040/0043. */
const isTenantCond = (e: string | null) => e !== null && /^tenant_id=select(public\.)?current_tenant_id(ascurrent_tenant_id)?$/.test(norm(e));

/** tenant_isolation válida: restrictiva, FOR ALL, aplica a authenticated, y ambas condiciones usan tenant_id. */
function isValidIsolationPolicy(p: PolicyRow): boolean {
  return (
    p.policyname === "tenant_isolation" &&
    p.permissive === "RESTRICTIVE" &&
    p.cmd === "ALL" &&
    (p.roles.includes("authenticated") || p.roles.includes("public")) &&
    /tenant_id/.test(p.qual ?? "") &&
    /tenant_id/.test(p.with_check ?? "") &&
    !isTrivial(p.qual) &&
    !isTrivial(p.with_check)
  );
}

/** Permisiva sin condición real (null, true, 1=1, auth.uid() is not null) en su condición efectiva. */
function isOpenPolicy(p: PolicyRow): boolean {
  if (p.cmd === "INSERT") return isTrivial(p.with_check);
  if (isTrivial(p.qual)) return true;
  return p.with_check !== null && isTrivial(p.with_check);
}

export async function collectIsolationGaps(db: Client): Promise<Gap[]> {
  const gaps = new Map<string, Gap>();
  const add = (kind: GapKind, object: string) => gaps.set(`${kind}:${object}`, { kind, object });
  const isPlatform = (t: string) => PLATFORM_TABLES.includes(t);

  // Tablas (normales y particionadas) del esquema public.
  const tables = await db.query<{ name: string; rls: boolean; forced: boolean; has_tenant: boolean }>(`
    select c.relname as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced,
           exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped) as has_tenant
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')`);

  const policies = await db.query<PolicyRow>(
    "select tablename, policyname, permissive, cmd, roles, qual, with_check from pg_policies where schemaname = 'public'",
  );

  for (const t of tables.rows) {
    if (isPlatform(t.name)) continue;
    const obj = `public.${t.name}`;
    if (!t.has_tenant) add("no_tenant_id", obj);
    if (!t.rls) add("rls_not_enabled", obj);
    else if (!t.forced) add("rls_not_forced", obj);
    const mine = policies.rows.filter((p) => p.tablename === t.name);
    if (!mine.some(isValidIsolationPolicy)) add("no_isolation_policy", obj);
    for (const p of mine) {
      if (p.permissive === "PERMISSIVE" && isOpenPolicy(p)) add("permissive_open_policy", obj);
    }
  }

  // Vistas: sin security_invoker leen con los permisos del dueño y saltean la RLS; las
  // materializadas no admiten RLS.
  const views = await db.query<{ name: string; kind: string; opts: string[] | null }>(`
    select c.relname as name, c.relkind as kind, c.reloptions as opts
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('v', 'm')`);
  for (const v of views.rows) {
    const invoker = (v.opts ?? []).some((o) => /^security_invoker=(true|on)$/i.test(o));
    if (v.kind === "m" || !invoker) add("view_bypasses_rls", `public.${v.name}`);
  }

  // Funciones security definer: search_path fijo y sin parámetro de tenant.
  const fns = await db.query<{ name: string; definer: boolean; config: string[] | null; args: string[] | null; sig: string }>(`
    select p.proname as name, p.prosecdef as definer, p.proconfig as config, p.proargnames as args,
           oidvectortypes(p.proargtypes) as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'`);
  for (const f of fns.rows) {
    if (!f.definer) continue;
    const obj = `public.${f.name}`;
    if (!(f.config ?? []).some((c) => c.startsWith("search_path="))) add("definer_no_search_path", obj);
    if (!DEFINER_TENANT_PARAM_ALLOWED.includes(`${f.name}(${f.sig})`) && (f.args ?? []).some((a) => /tenant/i.test(a))) add("definer_takes_tenant_param", obj);
  }

  // Buckets de storage: deben tener una política por prefijo de ONG (foldername).
  const buckets = await db.query<{ id: string }>("select id from storage.buckets");
  const storagePolicies = await db.query<{ qual: string | null; with_check: string | null }>(
    "select qual, with_check from pg_policies where schemaname = 'storage' and tablename = 'objects'",
  );
  for (const b of buckets.rows) {
    if (PLATFORM_BUCKETS.includes(b.id)) continue;
    const covered = storagePolicies.rows.some((p) => {
      const text = `${p.qual ?? ""} ${p.with_check ?? ""}`;
      return text.includes(`'${b.id}'`) && text.includes("foldername");
    });
    if (!covered) add("bucket_no_prefix_policy", `storage.${b.id}`);
  }

  // anon / PUBLIC no deben tener privilegios sobre public.
  const grants = await db.query<{ name: string }>(`
    select distinct table_name as name from information_schema.role_table_grants
    where table_schema = 'public' and grantee in ('anon', 'PUBLIC')
    union
    select distinct routine_name from information_schema.routine_privileges
    where routine_schema = 'public' and grantee in ('anon', 'PUBLIC')`);
  for (const g of grants.rows) add("anon_privilege", `public.${g.name}`);

  // EXECUTE de authenticated / tenant_service: igual a la lista permitida, ni más ni menos.
  const allow = loadExecAllowlist();
  for (const role of EXEC_ROLES) {
    const now = await executableFunctions(db, role);
    const allowed = new Set(allow[role] ?? []);
    for (const f of now) if (!allowed.has(f)) add("unexpected_execute", `public.${f}@${role}`);
    for (const f of allowed) if (!now.includes(f)) add("stale_execute_allowlist", `public.${f}@${role}`);
  }

  // tenant_service: privilegios y políticas iguales a tenant-service-grants.json (0040/0043). Por tabla o vista de
  // public y comando: GRANT del comando ⇔ está en el JSON ⇔ hay una política permisiva `tenant_service_<cmd>` de ese
  // comando, acotada a la ONG del token en TODAS sus condiciones: USING en select/update/delete y WITH CHECK en
  // insert/update (un update con USING de ONG y WITH CHECK (true) dejaría mover filas a otra ONG). Cualquier otra
  // política para tenant_service (p. ej. FOR ALL) también se reporta.
  const tsGrants = loadTenantServiceGrants();
  const rels = await db.query<{ name: string; s: boolean; i: boolean; u: boolean; d: boolean; other: boolean }>(`
    select c.relname as name,
           has_table_privilege('tenant_service', c.oid, 'select') as s, has_table_privilege('tenant_service', c.oid, 'insert') as i,
           has_table_privilege('tenant_service', c.oid, 'update') as u, has_table_privilege('tenant_service', c.oid, 'delete') as d,
           has_table_privilege('tenant_service', c.oid, 'truncate,references,trigger') as other
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')`);
  const tsPolicies = policies.rows.filter((p) => p.roles.includes("tenant_service"));
  for (const r of rels.rows) {
    const want = new Set(tsGrants[r.name] ?? []);
    const has: Record<TsOp, boolean> = { select: r.s, insert: r.i, update: r.u, delete: r.d };
    if (r.other) add("unexpected_tenant_service_grant", `public.${r.name}:truncate/references/trigger`);
    for (const op of TS_OPS) {
      const pol = tsPolicies.find(
        (p) =>
          p.tablename === r.name &&
          p.policyname === `tenant_service_${op}` &&
          p.permissive === "PERMISSIVE" &&
          p.cmd === op.toUpperCase() &&
          (op === "insert" ? p.qual === null : isTenantCond(p.qual)) &&
          (op === "insert" || op === "update" ? isTenantCond(p.with_check) : p.with_check === null),
      );
      if (has[op] && !want.has(op)) add("unexpected_tenant_service_grant", `public.${r.name}:${op}`);
      if (want.has(op) && (!has[op] || !pol)) add("missing_tenant_service_grant", `public.${r.name}:${op}`);
    }
  }
  for (const p of tsPolicies) {
    const op = p.cmd.toLowerCase() as TsOp;
    const ok = TS_OPS.includes(op) && p.policyname === `tenant_service_${op}` && (tsGrants[p.tablename] ?? []).includes(op);
    if (!ok) add("unexpected_tenant_service_grant", `public.${p.tablename}:policy ${p.policyname}`);
  }
  for (const t of Object.keys(tsGrants)) {
    if (!rels.rows.some((r) => r.name === t)) add("missing_tenant_service_grant", `public.${t}:no existe`);
  }

  return [...gaps.values()].sort((a, b) => gapKey(a).localeCompare(gapKey(b)));
}
