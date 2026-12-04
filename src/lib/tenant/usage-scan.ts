// Escáner de qué tablas y comandos usa el código por getTenantDb (Fase 3, Task 19; spec §6.3).
// Herramienta de test y del generador de 0040: no la importa código de la app.
//
// Usa el verificador de tipos de TypeScript con el tsconfig del repo: un `.from("t")` cuenta solo si ese `from`
// es el de la interfaz TenantDb (src/lib/tenant/db.ts), sin importar cómo se llame la variable (`db`, `supabase`,
// un `Pick<TenantDb, "from">` recibido por parámetro, `(await requestTenantDb()).from(...)`). Los clientes de
// sesión o de plataforma tienen otro `from` y no cuentan.
//
// Qué devuelve, por tabla, como privilegios que necesita el rol tenant_service:
//   - `select` / `insert` / `update` / `delete`: el primer método después de `from(...)`; `upsert` = insert + update.
//   - `select` también cuando hace falta leer filas para que el comando funcione con la RLS de Postgres:
//       * `update` y `delete` (PostgREST siempre manda filtros: el WHERE lee columnas → SELECT y su política);
//       * `upsert` (ON CONFLICT DO UPDATE lee la fila existente);
//       * cualquier `.select(...)` encadenado después de una escritura (RETURNING).
//   - `select` en cada tabla embebida en un `.select("…, tabla(…)")` (PostgREST la lee con el mismo rol).
// Falla cerrado: si un `from` de TenantDb no va seguido de un comando reconocible, si la tabla no es un literal
// (o una unión de literales) o si un select no es un literal, lanza con el archivo y la línea. Así ningún uso
// queda afuera de la matriz sin que el test lo note.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export type TenantOp = "select" | "insert" | "update" | "delete";
export const TENANT_OPS: readonly TenantOp[] = ["select", "insert", "update", "delete"];

const TENANT_DB_FILE = "src/lib/tenant/db.ts";
const SOURCE_EXT = /\.(?:[cm]?[jt]sx?)$/;
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "coverage", "dist"]);
/** Tests e infraestructura de tests: arman consultas a propósito (contratos, fakes). No son uso de la app. */
const EXCLUDED = /(?:\.test\.[cm]?[jt]sx?$|(?:^|\/)testing\/|\.d\.ts$)/;
const AGGREGATES = new Set(["count", "sum", "avg", "min", "max"]);
const FIRST_OPS: Record<string, TenantOp[]> = {
  select: ["select"],
  insert: ["insert"],
  upsert: ["insert", "update", "select"],
  update: ["update", "select"],
  delete: ["delete", "select"],
};

function walk(absDir: string, baseDir: string, out: string[]): void {
  if (!fs.existsSync(absDir)) return;
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(path.join(absDir, entry.name), baseDir, out);
    } else if (entry.isFile() && SOURCE_EXT.test(entry.name)) {
      out.push(path.relative(baseDir, path.join(absDir, entry.name)).split(path.sep).join("/"));
    }
  }
}

/** Tablas embebidas en un texto de select de PostgREST (`alias:tabla!hint(...)`, en cualquier nivel). */
export function embeddedTables(select: string): string[] {
  const s = select.replace(/\s+/g, "");
  const out: string[] = [];
  const re = /(?:^|[,(:.])([A-Za-z_][A-Za-z0-9_]*)((?:![A-Za-z0-9_]+)*)\(/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (AGGREGATES.has(m[1])) continue;
    out.push(m[1]);
  }
  return out;
}

/** Saca paréntesis, `as`, `!` y `satisfies` alrededor de una expresión (no cambian a qué builder se llama). */
function outer(node: ts.Node): ts.Node {
  let cur = node;
  while (
    ts.isParenthesizedExpression(cur.parent) ||
    ts.isAsExpression(cur.parent) ||
    ts.isNonNullExpression(cur.parent) ||
    ts.isSatisfiesExpression(cur.parent)
  ) {
    cur = cur.parent;
  }
  return cur;
}

/** Valores literales de texto de una expresión (literal, constante o unión de literales). null si no se sabe. */
function literalValues(checker: ts.TypeChecker, expr: ts.Expression): string[] | null {
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return [expr.text];
  const t = checker.getTypeAtLocation(expr);
  const parts = t.isUnion() ? t.types : [t];
  const out: string[] = [];
  for (const p of parts) {
    if (!p.isStringLiteral()) return null;
    out.push(p.value);
  }
  return out;
}

/**
 * Recorre `roots` (relativas a `baseDir`) y arma la matriz tabla → privilegios de tenant_service que necesita el
 * código. Sin tests ni `testing/`. Las tablas y los comandos salen ordenados.
 */
export function scanTenantDbUsage(roots: string[], baseDir: string = process.cwd()): Record<string, TenantOp[]> {
  const files: string[] = [];
  for (const r of roots) walk(path.resolve(baseDir, r), baseDir, files);
  const appFiles = files.filter((f) => !EXCLUDED.test(f)).sort();

  const cfg = ts.parseJsonConfigFileContent(ts.readConfigFile(path.join(baseDir, "tsconfig.json"), ts.sys.readFile).config, ts.sys, baseDir);
  const options = { ...cfg.options, noEmit: true, incremental: false };
  const program = ts.createProgram({ rootNames: appFiles.map((f) => path.resolve(baseDir, f)), options });
  const checker = program.getTypeChecker();
  const dbFile = path.resolve(baseDir, TENANT_DB_FILE);

  /** ¿Este `from` es el método de la interfaz TenantDb? */
  const isTenantDbFrom = (name: ts.MemberName): boolean => {
    const sym = checker.getSymbolAtLocation(name);
    const decls = sym?.declarations ?? [];
    return decls.some(
      (d) =>
        path.resolve(d.getSourceFile().fileName) === dbFile &&
        ts.isMethodSignature(d) &&
        ts.isInterfaceDeclaration(d.parent) &&
        d.parent.name.text === "TenantDb",
    );
  };

  /** ¿Un valor de este tipo tiene el `from` de TenantDb (directo, Pick<>, o en una unión)? */
  const carriesTenantDb = (t: ts.Type): boolean => {
    const parts = t.isUnion() ? t.types : [t];
    return parts.some((p) => {
      const from = p.getProperty("from");
      return !!from?.declarations?.some(
        (d) => path.resolve(d.getSourceFile().fileName) === dbFile && ts.isMethodSignature(d) && ts.isInterfaceDeclaration(d.parent) && d.parent.name.text === "TenantDb",
      );
    });
  };
  /**
   * Un TenantDb que pasa a un tipo sin el `from` de TenantDb (`as never`, parámetro `unknown`, tipo estructural
   * propio) deja de verse en el escáner: sus `.from()` ya no se reconocen. Se reporta como fuga.
   */
  const escapes: string[] = [];
  /** Accesos a `from` de TenantDb que el escáner no puede seguir (`db["from"](...)`, `const f = db.from`): fallan cerrado. */
  const hidden: string[] = [];
  const checkFlow = (expr: ts.Expression, target: ts.Type | undefined, at: string) => {
    if (!carriesTenantDb(checker.getTypeAtLocation(expr))) return;
    if (target && carriesTenantDb(target)) return;
    escapes.push(at);
  };

  const used = new Map<string, Set<TenantOp>>();
  const add = (table: string, ops: TenantOp[]) => {
    const set = used.get(table) ?? new Set<TenantOp>();
    for (const o of ops) set.add(o);
    used.set(table, set);
  };

  for (const f of appFiles) {
    const sf = program.getSourceFile(path.resolve(baseDir, f));
    if (!sf) continue;
    const where = (n: ts.Node) => `${f}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "from" &&
        isTenantDbFrom(node.expression.name)
      ) {
        const arg = node.arguments[0];
        const tables = arg ? literalValues(checker, arg) : null;
        if (!tables) throw new Error(`scanTenantDbUsage: tabla que no es un literal en ${where(node)}`);
        // cadena de métodos: from(...).cmd(...).x(...).select(...)
        const methods: { name: string; call: ts.CallExpression }[] = [];
        let cur: ts.Node = outer(node);
        while (ts.isPropertyAccessExpression(cur.parent) && ts.isCallExpression(cur.parent.parent) && cur.parent.parent.expression === cur.parent) {
          methods.push({ name: cur.parent.name.text, call: cur.parent.parent });
          cur = outer(cur.parent.parent);
        }
        const first = methods[0];
        const ops = first && FIRST_OPS[first.name];
        if (!ops) throw new Error(`scanTenantDbUsage: from(...) sin comando reconocible en ${where(node)}`);
        const need = new Set<TenantOp>(ops);
        for (const m of methods) {
          if (m.name !== "select") continue;
          need.add("select"); // select o RETURNING
          const selArg = m.call.arguments[0];
          if (!selArg) continue; // `*`
          const texts = literalValues(checker, selArg);
          if (!texts) throw new Error(`scanTenantDbUsage: select que no es un literal en ${where(m.call)}`);
          for (const text of texts) for (const emb of embeddedTables(text)) add(emb, ["select"]);
        }
        for (const t of tables) add(t, [...need]);
      }
      // `db["from"](...)` / `db[k](...)`: el acceso por corchetes esquiva el reconocimiento por nombre. Sobre un TenantDb solo
      // existe `from` (y `tenantId`): cualquier corchete que sea "from" o que no se pueda leer es una fuga.
      if (ts.isElementAccessExpression(node) && carriesTenantDb(checker.getTypeAtLocation(node.expression))) {
        const keys = literalValues(checker, node.argumentExpression);
        if (!keys || keys.includes("from")) hidden.push(where(node));
      }
      // `const f = db.from` (sin llamarlo en el acto): ya no se ve el comando ni la tabla
      if (
        ts.isPropertyAccessExpression(node) &&
        node.name.text === "from" &&
        isTenantDbFrom(node.name) &&
        !(ts.isCallExpression(outer(node).parent) && (outer(node).parent as ts.CallExpression).expression === outer(node))
      ) {
        hidden.push(where(node));
      }
      if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
        checkFlow(node.expression, checker.getTypeFromTypeNode(node.type), where(node));
      } else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        for (const a of node.arguments ?? []) checkFlow(a, checker.getContextualType(a), where(a));
      } else if ((ts.isPropertyAssignment(node) || ts.isVariableDeclaration(node)) && node.initializer) {
        // solo si hay un tipo destino (objeto literal sin tipo o `const x = db` conservan el tipo de TenantDb)
        const target = checker.getContextualType(node.initializer);
        if (target) checkFlow(node.initializer, target, where(node));
      } else if (ts.isShorthandPropertyAssignment(node)) {
        const target = checker.getContextualType(node.name);
        if (target) checkFlow(node.name, target, where(node));
      } else if (ts.isReturnStatement(node) && node.expression) {
        const target = checker.getContextualType(node.expression);
        if (target) checkFlow(node.expression, target, where(node));
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  if (hidden.length) throw new Error(`scanTenantDbUsage: acceso a \`from\` de TenantDb que el escáner no puede seguir (usá \`db.from("tabla").comando(...)\`):\n${hidden.join("\n")}`);
  if (escapes.length) throw new Error(`scanTenantDbUsage: TenantDb que pierde su tipo (tipá el parámetro como Pick<TenantDb, "from">):\n${escapes.join("\n")}`);

  const out: Record<string, TenantOp[]> = {};
  for (const t of [...used.keys()].sort()) out[t] = TENANT_OPS.filter((o) => used.get(t)!.has(o));
  return out;
}
