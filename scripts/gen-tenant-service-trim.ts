// Genera las migraciones de permisos de tenant_service a partir de supabase/tests/isolation/tenant-service-grants.json
// (Fase 3, Task 19; Fase 4, Task 1; spec §6.3). Las migraciones NO se editan a mano: se cambia el JSON y se regenera.
//   - 0040_tenant_service_trim.sql: la primera (Fase 3). Quedó fija: se genera desde tenant-service-grants.0040.json
//     (copia del JSON de la Fase 3) con renderTenantServiceTrim; usage-scan.test.ts verifica que coincida.
//   - 0043_tenant_service_modules.sql (Fase 4, Task 1): quedó fija; sale de tenant-service-grants.0043.json.
//   - LATEST_GENERATED (hoy 0059): regeneración completa e idempotente desde el JSON actual (renderTenantServiceRegen).
//     Cuando el código usa una tabla u operación nueva por getTenantDb: se actualiza el JSON, se genera una migración
//     nueva con --out y se sube LATEST_GENERATED.
//
// Uso:
//   pnpm exec tsx scripts/gen-tenant-service-trim.ts --out 0043_tenant_service_modules.sql  # escribe esa migración
//   pnpm exec tsx scripts/gen-tenant-service-trim.ts                                         # escribe LATEST_GENERATED
//   pnpm exec tsx scripts/gen-tenant-service-trim.ts --check  # falla si LATEST_GENERATED no coincide con el JSON
//
// El JSON dice, por tabla, qué privilegios necesita el rol tenant_service. Sale de scanTenantDbUsage
// (src/lib/tenant/usage-scan.ts) y se revisa a mano; src/lib/tenant/usage-scan.test.ts exige que lo que usa
// el código esté en el JSON y que el JSON no tenga nada que el código no use.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type TenantOp = "select" | "insert" | "update" | "delete";
const OPS: readonly TenantOp[] = ["select", "insert", "update", "delete"];
const IDENT = /^[a-z_][a-z0-9_]*$/;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const GRANTS_PATH = path.join(ROOT, "supabase/tests/isolation/tenant-service-grants.json");
export const GRANTS_0040_PATH = path.join(ROOT, "supabase/tests/isolation/tenant-service-grants.0040.json");
/** Copia del JSON con el que se generó 0043 (Fase 4, Task 1): 0043 quedó fija y rollback-0045 vuelve a esto. */
export const GRANTS_0043_PATH = path.join(ROOT, "supabase/tests/isolation/tenant-service-grants.0043.json");
export const MIGRATION_0043 = "0043_tenant_service_modules.sql";
/** Copia del JSON con el que se generó 0045 (Fase 4): 0045 quedó fija y rollback-0052 vuelve a esto. */
export const GRANTS_0045_PATH = path.join(ROOT, "supabase/tests/isolation/tenant-service-grants.0045.json");
export const MIGRATION_0045 = "0045_tenant_service_branding.sql";
/** Copia del JSON con el que se generó 0052 (módulo clínico): 0052 quedó fija y rollback-0059 vuelve a esto. */
export const GRANTS_0052_PATH = path.join(ROOT, "supabase/tests/isolation/tenant-service-grants.0052.json");
export const MIGRATION_0052 = "0052_tenant_service_clinical.sql";
/** Copia del JSON con el que se generó 0059 (incorporación): 0059 quedó fija y rollback-0085 vuelve a esto. */
export const GRANTS_0059_PATH = path.join(ROOT, "supabase/tests/isolation/tenant-service-grants.0059.json");
export const MIGRATION_0059 = "0059_tenant_service_onboarding.sql";
/** Copia del JSON con el que se generó 0085 (conexión MCP): 0085 quedó fija y rollback-0087 vuelve a esto. */
export const GRANTS_0085_PATH = path.join(ROOT, "supabase/tests/isolation/tenant-service-grants.0085.json");
export const MIGRATION_0085 = "0085_tenant_service_mcp.sql";
/** Copia del JSON con el que se generó 0087 (propuestas MCP): 0087 quedó fija y rollback-0091 vuelve a esto. */
export const GRANTS_0087_PATH = path.join(ROOT, "supabase/tests/isolation/tenant-service-grants.0087.json");
export const MIGRATION_0087 = "0087_tenant_service_proposals.sql";
/** Copia del JSON con el que se generó 0091 (portal del paciente): 0091 quedó fija y rollback-0100 vuelve a esto. */
export const GRANTS_0091_PATH = path.join(ROOT, "supabase/tests/isolation/tenant-service-grants.0091.json");
export const MIGRATION_0091 = "0091_tenant_service_portal_paciente.sql";
/** Copia del JSON con el que se generó 0100 (firmas): 0100 quedó fija y rollback-0102 vuelve a esto. */
export const GRANTS_0100_PATH = path.join(ROOT, "supabase/tests/isolation/tenant-service-grants.0100.json");
export const MIGRATION_0100 = "0100_tenant_service_firmas.sql";
export const MIGRATIONS_DIR = path.join(ROOT, "supabase/migrations");
export const MIGRATION_PATH = path.join(MIGRATIONS_DIR, "0040_tenant_service_trim.sql");
/** Última migración generada desde el JSON actual: la que valida --check. */
export const LATEST_GENERATED = "0102_tenant_service_contable.sql";
const MIGRATION_FILE = /^(\d{4})_[a-z0-9_]+\.sql$/;

const COND = "tenant_id = (select public.current_tenant_id())";

/** Política de un comando: SELECT y DELETE solo `using`, INSERT solo `with check`, UPDATE los dos. */
function policy(table: string, op: TenantOp): string {
  const head = `create policy tenant_service_${op} on public.${table} as permissive for ${op} to tenant_service`;
  if (op === "insert") return `${head}\n  with check (${COND});`;
  if (op === "update") return `${head}\n  using (${COND})\n  with check (${COND});`;
  return `${head}\n  using (${COND});`;
}

/** Valida el JSON: nombres simples, comandos conocidos, sin repetidos. Lanza con el motivo. */
export function validateGrants(grants: unknown): Record<string, TenantOp[]> {
  if (grants === null || typeof grants !== "object" || Array.isArray(grants)) throw new Error("grants: no es un objeto");
  for (const [t, ops] of Object.entries(grants)) {
    if (!IDENT.test(t)) throw new Error(`grants: nombre de tabla inválido: ${t}`);
    if (!Array.isArray(ops) || ops.length === 0) throw new Error(`grants: ${t} sin comandos`);
    for (const o of ops) if (!OPS.includes(o)) throw new Error(`grants: comando desconocido en ${t}: ${o}`);
    if (new Set(ops).size !== ops.length) throw new Error(`grants: comandos repetidos en ${t}`);
  }
  return grants as Record<string, TenantOp[]>;
}

/** Texto completo de la migración 0040. Determinista: tablas y comandos en orden fijo. */
export function renderTenantServiceTrim(input: unknown): string {
  const grants = validateGrants(input);
  const tables = Object.keys(grants).sort();
  const lines: string[] = [
    "-- 0040: tenant_service con permisos mínimos (Fase 3, Task 19). Spec §6.3 y §12.2.",
    "--",
    "-- GENERADA por scripts/gen-tenant-service-trim.ts a partir de supabase/tests/isolation/tenant-service-grants.json.",
    "-- No se edita a mano: se cambia el JSON y se vuelve a generar (usage-scan.test.ts verifica que coincidan).",
    "--",
    "-- Antes (0029 y 0035): una política tenant_service_all (FOR ALL) y SELECT/INSERT/UPDATE/DELETE en cada tabla de",
    "-- ONG, SELECT en tenant_users y en las vistas finance_account_balances y supply_stock.",
    "-- Ahora: tenant_service tiene solo lo que el código usa por getTenantDb (matriz de scanTenantDbUsage):",
    "--   1. se borra toda política tenant_service_all de public y se le quita a tenant_service todo privilegio sobre",
    "--      las tablas y vistas de public (tablas sin uso, tenant_users y las vistas quedan sin ningún privilegio);",
    "--   2. por tabla del JSON: GRANT solo de esos comandos y una política permisiva por comando",
    "--      (tenant_service_select / _insert / _update / _delete), acotada a la ONG del token.",
    "-- La política restrictiva tenant_isolation de cada tabla no cambia. EXECUTE de funciones no cambia",
    "-- (current_tenant_id y tenant_is_active, ver exec.allowlist.json). Storage (0039) no cambia.",
    "--",
    "-- Reversa: bloque `rollback-0040` en docs/runbooks/tenancy-rollback.md.",
    "",
    "begin;",
    "",
    "-- ---------- 1. sin tenant_service_all y sin privilegios de tenant_service en public ----------",
    "do $$",
    "declare",
    "  r record;",
    "begin",
    "  for r in select tablename from pg_policies where schemaname = 'public' and policyname = 'tenant_service_all' loop",
    "    execute format('drop policy tenant_service_all on public.%I', r.tablename);",
    "  end loop;",
    "  for r in",
    "    select c.relname from pg_class c",
    "    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')",
    "  loop",
    "    execute format('revoke all on public.%I from tenant_service', r.relname);",
    "  end loop;",
    "end",
    "$$;",
    "",
    "-- ---------- 2. por tabla: solo los comandos que usa el código ----------",
  ];
  for (const t of tables) {
    const ops = OPS.filter((o) => grants[t].includes(o));
    lines.push("", `-- ${t}: ${ops.join(", ")}`, `grant ${ops.join(", ")} on public.${t} to tenant_service;`);
    for (const o of ops) lines.push(policy(t, o));
  }
  lines.push("", "commit;", "");
  return lines.join("\n");
}

/**
 * Cuerpo de una regeneración completa: borra TODA política tenant_service_* (y tenant_service_all) de public, le
 * quita a tenant_service todo privilegio sobre tablas y vistas de public, y vuelve a crear GRANT y políticas por
 * comando según `grants`. Idempotente: correrlo dos veces deja lo mismo. Sin begin/commit.
 */
export function renderRegenBody(input: unknown): string[] {
  const grants = validateGrants(input);
  const lines: string[] = [
    "-- ---------- 1. sin políticas ni privilegios de tenant_service en public ----------",
    "do $$",
    "declare",
    "  r record;",
    "begin",
    "  for r in",
    "    select tablename, policyname from pg_policies",
    "    where schemaname = 'public'",
    "      and policyname in ('tenant_service_all', 'tenant_service_select', 'tenant_service_insert', 'tenant_service_update', 'tenant_service_delete')",
    "  loop",
    "    execute format('drop policy %I on public.%I', r.policyname, r.tablename);",
    "  end loop;",
    "  for r in",
    "    select c.relname from pg_class c",
    "    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')",
    "  loop",
    "    execute format('revoke all on public.%I from tenant_service', r.relname);",
    "  end loop;",
    "end",
    "$$;",
    "",
    "-- ---------- 2. por tabla: solo los comandos que usa el código ----------",
  ];
  for (const t of Object.keys(grants).sort()) {
    const ops = OPS.filter((o) => grants[t].includes(o));
    lines.push("", `-- ${t}: ${ops.join(", ")}`, `grant ${ops.join(", ")} on public.${t} to tenant_service;`);
    for (const o of ops) lines.push(policy(t, o));
  }
  return lines;
}

/** Número de una migración (`0043_x.sql` → "0043"). Lanza si el nombre no tiene la forma NNNN_nombre.sql. */
export function migrationVersion(file: string): string {
  const m = MIGRATION_FILE.exec(file);
  if (!m) throw new Error(`nombre de migración inválido: ${file} (se espera NNNN_nombre.sql)`);
  return m[1];
}

/** Texto completo de una migración de regeneración (`file` = nombre del archivo, va en el encabezado). */
export function renderTenantServiceRegen(input: unknown, file: string): string {
  const v = migrationVersion(file);
  return [
    `-- ${v}: permisos de tenant_service regenerados desde el código (spec §6.3 y §12.2).`,
    "--",
    "-- GENERADA por scripts/gen-tenant-service-trim.ts a partir de supabase/tests/isolation/tenant-service-grants.json.",
    "-- No se edita a mano: se cambia el JSON y se vuelve a generar (usage-scan.test.ts y `--check` verifican que coincidan).",
    "--",
    "-- Regeneración completa e idempotente: borra todas las políticas tenant_service_* de public y todo privilegio de",
    "-- tenant_service sobre tablas y vistas de public, y vuelve a dar por tabla solo los comandos del JSON, con una",
    "-- política permisiva por comando acotada a la ONG del token (SELECT y DELETE `using`, INSERT `with check`, UPDATE",
    "-- los dos). La política restrictiva tenant_isolation, EXECUTE de funciones y storage no cambian.",
    "--",
    `-- Reversa: bloque \`rollback-${v}\` en docs/runbooks/tenancy-rollback.md.`,
    "",
    "begin;",
    "",
    ...renderRegenBody(input),
    "",
    "commit;",
    "",
  ].join("\n");
}

/**
 * Bloque de reversa de una regeneración: vuelve a los permisos de `previous` (el JSON de la migración anterior) y borra
 * la fila de la migración en supabase_migrations. Es el texto del bloque `rollback-NNNN` del runbook (un test lo compara).
 */
export function renderTenantServiceRollback(previous: unknown, file: string, previousLabel: string): string {
  const v = migrationVersion(file);
  return [
    `-- Reversa ${v}: tenant_service vuelve a los permisos de ${previousLabel} (regeneración completa, idempotente).`,
    "begin;",
    ...renderRegenBody(previous),
    "",
    `delete from supabase_migrations.schema_migrations where version = '${v}';`,
    "commit;",
  ].join("\n");
}

function main(): void {
  const grants = JSON.parse(readFileSync(GRANTS_PATH, "utf8"));
  const argv = process.argv.slice(2);
  if (argv.includes("--check")) {
    const file = path.join(MIGRATIONS_DIR, LATEST_GENERATED);
    if (readFileSync(file, "utf8") !== renderTenantServiceRegen(grants, LATEST_GENERATED)) {
      console.error(`${LATEST_GENERATED} no coincide con tenant-service-grants.json: correr scripts/gen-tenant-service-trim.ts --out ${LATEST_GENERATED}`);
      process.exit(1);
    }
    if (readFileSync(MIGRATION_PATH, "utf8") !== renderTenantServiceTrim(JSON.parse(readFileSync(GRANTS_0040_PATH, "utf8")))) {
      console.error("0040 no coincide con tenant-service-grants.0040.json: 0040 quedó fija, no se edita");
      process.exit(1);
    }
    if (readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0043), "utf8") !== renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0043_PATH, "utf8")), MIGRATION_0043)) {
      console.error("0043 no coincide con tenant-service-grants.0043.json: 0043 quedó fija, no se edita");
      process.exit(1);
    }
    if (readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0052), "utf8") !== renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0052_PATH, "utf8")), MIGRATION_0052)) {
      console.error("0052 no coincide con tenant-service-grants.0052.json: 0052 quedó fija, no se edita");
      process.exit(1);
    }
    if (readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0059), "utf8") !== renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0059_PATH, "utf8")), MIGRATION_0059)) {
      console.error("0059 no coincide con tenant-service-grants.0059.json: 0059 quedó fija, no se edita");
      process.exit(1);
    }
    if (readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0085), "utf8") !== renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0085_PATH, "utf8")), MIGRATION_0085)) {
      console.error("0085 no coincide con tenant-service-grants.0085.json: 0085 quedó fija, no se edita");
      process.exit(1);
    }
    if (readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0087), "utf8") !== renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0087_PATH, "utf8")), MIGRATION_0087)) {
      console.error("0087 no coincide con tenant-service-grants.0087.json: 0087 quedó fija, no se edita");
      process.exit(1);
    }
    if (readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0091), "utf8") !== renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0091_PATH, "utf8")), MIGRATION_0091)) {
      console.error("0091 no coincide con tenant-service-grants.0091.json: 0091 quedó fija, no se edita");
      process.exit(1);
    }
    if (readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0100), "utf8") !== renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0100_PATH, "utf8")), MIGRATION_0100)) {
      console.error("0100 no coincide con tenant-service-grants.0100.json: 0100 quedó fija, no se edita");
      process.exit(1);
    }
    console.log(`${LATEST_GENERATED} coincide con el JSON (y 0040/0043/0052/0059/0085/0087/0091/0100 con sus copias .json)`);
    return;
  }
  const i = argv.indexOf("--out");
  const out = i >= 0 ? argv[i + 1] : LATEST_GENERATED;
  if (!out || path.basename(out) !== out) throw new Error("--out recibe solo el nombre del archivo (NNNN_nombre.sql), sin carpeta");
  if (out === path.basename(MIGRATION_PATH)) throw new Error("0040 quedó fija: no se regenera con --out");
  if (out === MIGRATION_0043) throw new Error("0043 quedó fija: no se regenera con --out");
  if (out === MIGRATION_0052) throw new Error("0052 quedó fija: no se regenera con --out");
  if (out === MIGRATION_0059) throw new Error("0059 quedó fija: no se regenera con --out");
  if (out === MIGRATION_0085) throw new Error("0085 quedó fija: no se regenera con --out");
  if (out === MIGRATION_0087) throw new Error("0087 quedó fija: no se regenera con --out");
  if (out === MIGRATION_0091) throw new Error("0091 quedó fija: no se regenera con --out");
  if (out === MIGRATION_0100) throw new Error("0100 quedó fija: no se regenera con --out");
  const file = path.join(MIGRATIONS_DIR, out);
  writeFileSync(file, renderTenantServiceRegen(grants, out));
  console.log(`escrito ${path.relative(ROOT, file)}`);
  if (out !== LATEST_GENERATED) console.log(`ojo: LATEST_GENERATED sigue en ${LATEST_GENERATED}; subilo a ${out} para que --check lo valide`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
