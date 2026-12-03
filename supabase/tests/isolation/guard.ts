import type { Client } from "pg";

// Guardia de completitud de aislamiento multi-tenant (spec §12.2). Consulta el catálogo de la base
// y lista todo lo que todavía no cumple el contrato de aislamiento.

export type GapKind =
  | "no_tenant_id"
  | "rls_not_enabled"
  | "rls_not_forced"
  | "no_isolation_policy"
  | "permissive_open_policy"
  | "definer_no_search_path"
  | "definer_takes_tenant_param"
  | "bucket_no_prefix_policy"
  | "anon_privilege";

export type Gap = { kind: GapKind; object: string };

export const gapKey = (g: Gap): string => `${g.kind}:${g.object}`;

/** Tablas de plataforma que no llevan tenant_id (spec §5.1). Vacía hasta que existan. */
export const PLATFORM_TABLES: readonly string[] = [];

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

  const policies = await db.query<{ tablename: string; policyname: string; permissive: string; cmd: string; qual: string | null; with_check: string | null }>(
    "select tablename, policyname, permissive, cmd, qual, with_check from pg_policies where schemaname = 'public'",
  );

  for (const t of tables.rows) {
    if (isPlatform(t.name)) continue;
    const obj = `public.${t.name}`;
    if (!t.has_tenant) add("no_tenant_id", obj);
    if (!t.rls) add("rls_not_enabled", obj);
    else if (!t.forced) add("rls_not_forced", obj);
    const mine = policies.rows.filter((p) => p.tablename === t.name);
    if (!mine.some((p) => p.policyname === "tenant_isolation" && p.permissive === "RESTRICTIVE")) add("no_isolation_policy", obj);
    for (const p of mine) {
      if (p.permissive !== "PERMISSIVE") continue;
      const effective = p.cmd === "INSERT" ? p.with_check : p.qual;
      if (effective === null || effective.trim() === "true") add("permissive_open_policy", obj);
    }
  }

  // Funciones security definer: search_path fijo y sin parámetro de tenant.
  const fns = await db.query<{ name: string; definer: boolean; config: string[] | null; args: string[] | null }>(`
    select p.proname as name, p.prosecdef as definer, p.proconfig as config, p.proargnames as args
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'`);
  for (const f of fns.rows) {
    if (!f.definer) continue;
    const obj = `public.${f.name}`;
    if (!(f.config ?? []).some((c) => c.startsWith("search_path="))) add("definer_no_search_path", obj);
    if ((f.args ?? []).some((a) => /tenant_id/.test(a))) add("definer_takes_tenant_param", obj);
  }

  // Buckets de storage: deben tener una política por prefijo de ONG (foldername).
  const buckets = await db.query<{ id: string }>("select id from storage.buckets");
  const storagePolicies = await db.query<{ qual: string | null; with_check: string | null }>(
    "select qual, with_check from pg_policies where schemaname = 'storage' and tablename = 'objects'",
  );
  for (const b of buckets.rows) {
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

  return [...gaps.values()].sort((a, b) => gapKey(a).localeCompare(gapKey(b)));
}
