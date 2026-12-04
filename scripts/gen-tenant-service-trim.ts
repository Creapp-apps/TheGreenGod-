// Genera supabase/migrations/0040_tenant_service_trim.sql a partir de supabase/tests/isolation/tenant-service-grants.json
// (Fase 3, Task 19; spec §6.3). La migración NO se edita a mano: se cambia el JSON y se vuelve a generar.
//
// Uso:
//   pnpm exec tsx scripts/gen-tenant-service-trim.ts          # escribe la migración
//   pnpm exec tsx scripts/gen-tenant-service-trim.ts --check  # falla si la migración no coincide con el JSON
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
export const MIGRATION_PATH = path.join(ROOT, "supabase/migrations/0040_tenant_service_trim.sql");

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

function main(): void {
  const sql = renderTenantServiceTrim(JSON.parse(readFileSync(GRANTS_PATH, "utf8")));
  if (process.argv.includes("--check")) {
    const current = readFileSync(MIGRATION_PATH, "utf8");
    if (current !== sql) {
      console.error("0040 no coincide con tenant-service-grants.json: correr scripts/gen-tenant-service-trim.ts");
      process.exit(1);
    }
    console.log("0040 coincide con el JSON");
    return;
  }
  writeFileSync(MIGRATION_PATH, sql);
  console.log(`escrito ${path.relative(ROOT, MIGRATION_PATH)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
