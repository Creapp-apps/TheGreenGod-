// Módulos que pasaron a getTenantDb en la migración 0043 (Fase 4, Task 1): dispensario, finanzas, expedientes,
// bandeja y conversión de leads. En ellos el cliente de sesión (`createServerClient` de @/lib/supabase/server) solo
// puede llamar a las RPC de SESSION_RPC_EXCEPTIONS (las que necesitan auth.uid()). Nada de `.from(`, `.auth`,
// `.storage` ni pasarlo a otra función (un helper podría hacer `.from` con él). Se lee el código con el parser de
// TypeScript, no con regex.
//
// Inventario de roles (Paso 1 de la Task 1). Al pasar del cliente de sesión a getTenantDb, la RLS de `authenticated`
// (0025/0029) deja de frenar por rol: tenant_service no mira el rol. Lo que hacía cada política queda en el código:
//   tabla (operación que usa el módulo)        RLS de authenticated                  chequeo en código que la reemplaza
//   members (select)                           P, A, T; médico solo sus pacientes    dispensario: requirePermission("dispensario") = P, A
//                                                                                     finanzas: requirePermission("finanzas") = P, T
//   members (select, insert) en convert        P, A                                  requirePermission("socios.editar") = P, A
//   strains (select)                           can_front_office() = P, A             requirePermission("dispensario") = P, A
//   dispensations (select, insert, update)     can_front_office() = P, A             requirePermission("dispensario") = P, A
//   finance_accounts, finance_categories,      can_finance() = P, T                  requirePermission("finanzas") = P, T
//   finance_movements, member_payments (select)
//   finance_movements (insert)                 can_finance() y created_by=auth.uid() requirePermission("finanzas") y created_by = id del perfil de la sesión
//   reprocann_cases (select, update)           P, A; médico doctor_id=my_doctor_id() requireAnyPermission("expedientes.todos", "expedientes.propios")
//                                                                                     + scopeDoctorId/allowsDoctor (fuera de alcance = no_encontrado) y el
//                                                                                     update del médico filtra doctor_id = su ficha
//   reprocann_cases: trigger guard_medico_case_update (no ve el rol con tenant_service): updateCaseDetails solo escribe
//                                              codigo_vinculacion, fechas, credential_url, notes y rejection_reason; el estado va por advance_case (sesión)
//   case_events (select)                       P, A; médico solo de sus expedientes  getCase: allowsDoctor antes de leer eventos; listPendingEvents: solo alcance "all"
//   contacts (select, insert, update)          P, A (lectura: T socios, médico pac.) createCase: requirePermission("expedientes.todos") = P, A; convert: "socios.editar"
//   leads (select, update)                     can_front_office() = P, A             bandeja: requirePermission("bandeja") = P, A; convert: "socios.editar" = P, A
//   conversations (select)                     can_front_office() = P, A             requirePermission("bandeja") = P, A
//   profiles (select, directorio)              is_admin / front office / el propio   requirePermission("bandeja") = P, A
// app-idor.db.test.ts corre estos módulos con Tesorería, Médico y Administración y exige el rechazo donde la matriz
// de permissions.ts lo niega.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { describe, expect, test } from "vitest";
import { SESSION_RPC_EXCEPTIONS } from "@/lib/platform/allowlist";

export const MIGRATED_0043 = [
  "src/app/admin/dispensario/actions.ts",
  "src/app/admin/finanzas/actions.ts",
  "src/app/admin/expedientes/actions.ts",
  "src/app/admin/inbox-data.ts",
  "src/app/admin/socios/convert-actions.ts",
  "src/app/admin/incorporacion/actions.ts",
] as const;

const SESSION_MODULE = "@/lib/supabase/server";

/** Saca await, paréntesis, `as`, `!` y `satisfies` alrededor de una expresión. */
function outer(node: ts.Node): ts.Node {
  let cur = node;
  while (
    ts.isAwaitExpression(cur.parent) ||
    ts.isParenthesizedExpression(cur.parent) ||
    ts.isAsExpression(cur.parent) ||
    ts.isNonNullExpression(cur.parent) ||
    ts.isSatisfiesExpression(cur.parent)
  ) {
    cur = cur.parent;
  }
  return cur;
}

/**
 * Usos del cliente de sesión que no son `.rpc("<permitida>", …)`. `file` solo se usa para los mensajes.
 * Sigue el valor de `createServerClient()` en el acto (`(await createServerClient()).rpc(…)`) o guardado en una
 * constante (`const s = await createServerClient(); s.rpc(…)`), dentro del bloque donde se declaró.
 */
export function sessionClientViolations(file: string, text: string, allowed: readonly string[]): string[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out: string[] = [];
  const at = (n: ts.Node) => `${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;

  // nombres locales de createServerClient (con alias) y namespaces del módulo de sesión
  const names = new Set<string>();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || st.moduleSpecifier.text !== SESSION_MODULE) continue;
    const b = st.importClause?.namedBindings;
    if (b && ts.isNamespaceImport(b)) out.push(`${at(st)}: import * del cliente de sesión (no se puede seguir)`);
    if (b && ts.isNamedImports(b)) for (const el of b.elements) if ((el.propertyName ?? el.name).text === "createServerClient") names.add(el.name.text);
  }
  if (names.size === 0) return out;

  /** El valor del cliente en `expr` (ya sin await/paréntesis) solo puede ser receptor de `.rpc("permitida", …)`. */
  const checkUse = (expr: ts.Node) => {
    const p = expr.parent;
    if (ts.isPropertyAccessExpression(p) && p.expression === expr && p.name.text === "rpc" && ts.isCallExpression(p.parent) && p.parent.expression === p) {
      const arg = p.parent.arguments[0];
      if (!arg || !(ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg))) out.push(`${at(p)}: rpc con un nombre que no es literal`);
      else if (!allowed.includes(arg.text)) out.push(`${at(p)}: rpc("${arg.text}") fuera de SESSION_RPC_EXCEPTIONS`);
      return;
    }
    const what = ts.isPropertyAccessExpression(p) && p.expression === expr ? `.${p.name.text}` : ts.SyntaxKind[p.kind];
    out.push(`${at(expr)}: cliente de sesión usado como ${what} (solo se permite .rpc de SESSION_RPC_EXCEPTIONS)`);
  };

  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && names.has(node.text) && !ts.isImportSpecifier(node.parent)) {
      const call = node.parent;
      if (!(ts.isCallExpression(call) && call.expression === node)) {
        out.push(`${at(node)}: createServerClient usado sin llamarlo`);
      } else {
        const v = outer(call);
        const decl = v.parent;
        if (ts.isVariableDeclaration(decl) && decl.initializer === v && ts.isIdentifier(decl.name)) {
          // constante con el cliente: cada referencia dentro del bloque que la declara tiene que ser `.rpc(…)`
          const name = decl.name.text;
          let scope: ts.Node = decl;
          while (scope.parent && !ts.isBlock(scope) && !ts.isSourceFile(scope)) scope = scope.parent;
          const refs = (n: ts.Node): void => {
            if (ts.isIdentifier(n) && n.text === name && n !== decl.name && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) checkUse(outer(n));
            ts.forEachChild(n, refs);
          };
          refs(scope);
        } else if (ts.isVariableDeclaration(decl) && decl.initializer === v) {
          out.push(`${at(decl)}: desestructurar el cliente de sesión no se puede seguir`);
        } else {
          checkUse(v);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

describe("cliente de sesión en los módulos de 0043", () => {
  test("los módulos migrados solo usan el cliente de sesión para las RPC de SESSION_RPC_EXCEPTIONS", () => {
    const violations: string[] = [];
    for (const f of MIGRATED_0043) {
      const text = fs.readFileSync(path.resolve(f), "utf8");
      violations.push(...sessionClientViolations(f, text, SESSION_RPC_EXCEPTIONS[f]?.rpcs ?? []));
    }
    expect(violations).toEqual([]);
  });

  test("SESSION_RPC_EXCEPTIONS solo nombra módulos migrados, con motivo, y cada RPC listada se usa", () => {
    const stale: string[] = [];
    for (const [f, e] of Object.entries(SESSION_RPC_EXCEPTIONS)) {
      if (!(MIGRATED_0043 as readonly string[]).includes(f)) stale.push(`${f}: no es un módulo migrado`);
      if (e.reason.length < 40) stale.push(`${f}: motivo corto`);
      const text = fs.readFileSync(path.resolve(f), "utf8");
      // cada RPC permitida aparece en una llamada real (si se deja de usar, se saca de la lista)
      for (const r of e.rpcs) if (!sessionClientViolations(f, text, e.rpcs.filter((x) => x !== r)).some((v) => v.includes(`rpc("${r}")`))) stale.push(`${f}: ${r} no se usa`);
    }
    expect(stale).toEqual([]);
  });

  test("muerde: .from, .auth, pasar el cliente, una RPC no listada o un nombre no literal son violaciones", () => {
    const head = `import { createServerClient as csc } from "@/lib/supabase/server";\n`;
    const v = (body: string) => sessionClientViolations("x.ts", head + body, ["ok_rpc"]);
    expect(v(`export async function a() { await (await csc()).rpc("ok_rpc", {}); const s = await csc(); await s.rpc("ok_rpc"); }`)).toEqual([]);
    expect(v(`export async function a() { await (await csc()).from("leads").select(); }`)).toEqual([expect.stringMatching(/x\.ts:2: .*\.from/)]);
    expect(v(`export async function a() { const s = await csc(); await s.auth.getUser(); }`)).toEqual([expect.stringMatching(/\.auth/)]);
    expect(v(`declare function helper(x: unknown): void;\nexport async function a() { const s = await csc(); helper(s); }`)).toEqual([expect.stringMatching(/x\.ts:3: .*CallExpression/)]);
    expect(v(`export async function a() { await (await csc()).rpc("otra_rpc"); }`)).toEqual([expect.stringMatching(/otra_rpc/)]);
    expect(v(`export async function a(n: string) { await (await csc()).rpc(n); }`)).toEqual([expect.stringMatching(/no es literal/)]);
    expect(v(`export async function a() { const { from } = await csc(); }`)).toEqual([expect.stringMatching(/desestructurar/)]);
    expect(v(`export const f = csc;`)).toEqual([expect.stringMatching(/sin llamarlo/)]);
    expect(sessionClientViolations("x.ts", `import * as s from "@/lib/supabase/server";\n`, [])).toEqual([expect.stringMatching(/import \*/)]);
    // un archivo real: tmp con una mutación (from en el cliente de sesión) también se marca
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "session-scan-"));
    const f = path.join(dir, "m.ts");
    fs.writeFileSync(f, head + `export async function a() { const supabase = await csc(); return supabase.from("members").select("id"); }`);
    expect(sessionClientViolations("m.ts", fs.readFileSync(f, "utf8"), [])).toHaveLength(1);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
