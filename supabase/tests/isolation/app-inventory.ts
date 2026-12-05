// Inventario generado de los entrypoints de la app (spec §12.5): Server Actions y route handlers.
// Se lee el árbol con el parser de TypeScript (no con regex): un "use server" en un comentario no cuenta,
// los alias de export (`export { h as GET }`) sí, y los exports de tipos se ignoran.
// Herramienta de test: no la importa código de la app.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { scanSource } from "../../../src/lib/platform/ast-scan";

export type EntrypointKind = "action" | "route";
export type AppEntrypoint = { id: string; file: string; exportName: string; kind: EntrypointKind };

/** Métodos que Next sirve desde un route.ts. */
export const ROUTE_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"]);

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SOURCE_EXT = /\.(?:[cm]?[jt]sx?)$/;
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "coverage", "dist"]);
const ROUTE_FILE = /^route\.[cm]?[jt]sx?$/;

function walk(dir: string, out: string[]): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), out);
    } else if (SOURCE_EXT.test(entry.name) && !entry.name.endsWith(".d.ts") && !TEST_FILE.test(entry.name)) {
      out.push(path.join(dir, entry.name));
    }
  }
}

function scriptKind(file: string): ts.ScriptKind {
  if (file.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (file.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

/** ¿Las primeras sentencias (el prólogo de directivas) incluyen "use server"? */
function hasUseServer(statements: readonly ts.Statement[]): boolean {
  for (const s of statements) {
    if (!ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression)) return false;
    if (s.expression.text === "use server") return true;
  }
  return false;
}

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === kind);

/**
 * Nombres exportados con valor en tiempo de ejecución (los `type`/`interface` y los `export type {…}` no cuentan).
 * `export * from` no se puede resolver sin seguir el otro módulo: lanza, así nadie esconde actions detrás de él.
 */
function runtimeExports(sf: ts.SourceFile, rel: string): string[] {
  const names: string[] = [];
  for (const s of sf.statements) {
    if (ts.isExportDeclaration(s)) {
      if (s.isTypeOnly) continue;
      if (!s.exportClause || ts.isNamespaceExport(s.exportClause)) {
        throw new Error(`${rel}: \`export * from\` no se puede inventariar; exportá cada nombre explícito`);
      }
      for (const el of s.exportClause.elements) if (!el.isTypeOnly) names.push(el.name.text);
      continue;
    }
    if (ts.isExportAssignment(s)) {
      names.push("default");
      continue;
    }
    if (!hasModifier(s, ts.SyntaxKind.ExportKeyword)) continue;
    const isDefault = hasModifier(s, ts.SyntaxKind.DefaultKeyword);
    if (ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) {
      names.push(isDefault ? "default" : (s.name?.text ?? "default"));
    } else if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) {
        if (!ts.isIdentifier(d.name)) throw new Error(`${rel}: export desestructurado no soportado; exportá cada nombre explícito`);
        names.push(d.name.text);
      }
    } else if (ts.isEnumDeclaration(s)) {
      names.push(s.name.text);
    }
    // interface, type alias y declare module no existen en tiempo de ejecución.
  }
  return names;
}

type FnNode = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration;

const isFn = (n: ts.Node): n is FnNode =>
  ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);

/** Nombre legible de una función: el suyo, el de la variable/propiedad/atributo JSX que la recibe, o null. */
function fnName(n: FnNode): string | null {
  if ((ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n)) && n.name) return n.name.text;
  if (ts.isMethodDeclaration(n) && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name))) return n.name.text;
  const p = n.parent;
  if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
  if (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) return p.name.text;
  if (ts.isJsxExpression(p) && ts.isJsxAttribute(p.parent)) return p.parent.name.getText();
  return null;
}

/**
 * Server Actions inline: funciones cuyo cuerpo empieza con la directiva "use server" (las de las páginas).
 * Next las expone como endpoints igual que las de un archivo "use server"; los argumentos los manda el cliente.
 * Nombre: cadena de funciones contenedoras + la propia (`Pagina.guardar`).
 */
function inlineActions(sf: ts.SourceFile): string[] {
  const out: string[] = [];
  const seen = new Map<string, number>();
  const visit = (node: ts.Node, chain: string[]) => {
    let next = chain;
    if (isFn(node)) {
      const own = fnName(node) ?? "anonima";
      next = [...chain, own];
      if (node.body && ts.isBlock(node.body) && hasUseServer(node.body.statements)) {
        const base = next.join(".");
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        out.push(n === 1 ? base : `${base}~${n}`);
      }
    }
    ts.forEachChild(node, (c) => visit(c, next));
  };
  visit(sf, []);
  return out;
}

/**
 * Todos los entrypoints de la app, ordenados por id (`<archivo>#<export>`):
 * - archivos de src/ con la directiva "use server": cada export con valor es una action (Next exige que sean async);
 * - funciones con "use server" inline en cualquier archivo de src/ (las de las páginas);
 * - route.ts de src/app/: cada export GET, HEAD, OPTIONS, POST, PUT, PATCH o DELETE.
 * Se recorre src/ entero (no solo src/app/) porque un módulo "use server" de src/lib también es un endpoint.
 * Tests (*.test.*) y declaraciones (.d.ts) quedan afuera.
 */
export function listAppEntrypoints(root: string = REPO_ROOT): AppEntrypoint[] {
  const files: string[] = [];
  walk(path.join(root, "src"), files);
  const out: AppEntrypoint[] = [];
  for (const abs of files) {
    const rel = path.relative(root, abs).split(path.sep).join("/");
    const sf = ts.createSourceFile(abs, fs.readFileSync(abs, "utf8"), ts.ScriptTarget.Latest, true, scriptKind(abs));
    const add = (exportName: string, kind: EntrypointKind) => out.push({ id: `${rel}#${exportName}`, file: rel, exportName, kind });
    const fileLevel = hasUseServer(sf.statements);
    if (fileLevel) for (const name of runtimeExports(sf, rel)) add(name, "action");
    if (rel.startsWith("src/app/") && ROUTE_FILE.test(path.basename(rel))) {
      for (const name of runtimeExports(sf, rel)) if (ROUTE_METHODS.has(name)) add(name, "route");
    }
    // En un archivo "use server" las directivas internas son redundantes: ya está cada export.
    if (!fileLevel) for (const name of inlineActions(sf)) add(name, "action");
  }
  out.sort((a, b) => a.id.localeCompare(b.id));
  const dup = out.find((e, i) => i > 0 && out[i - 1].id === e.id);
  if (dup) throw new Error(`entrypoint repetido: ${dup.id}`);
  return out;
}

export type InventoryProblems = {
  /** Entrypoints sin caso ni pendiente. */
  missing: string[];
  /** Casos o pendientes de entrypoints que ya no existen. */
  stale: string[];
  /** Entrypoints que están a la vez en casos y en pendientes. */
  duplicated: string[];
  /** Pendientes asignados a una tarea que no cubre IDOR en el plan. */
  badTask: string[];
  /** Pendientes de una tarea que ya cerró (tarea ≤ la actual). */
  overdue: string[];
  /** Casos public/platform/fixed-tenant sin justificación. */
  noReason: string[];
  /** Pendientes (de cualquier tarea, también la última) cuyo archivo ya está migrado: tienen que tener su caso. */
  migratedNoCase: string[];
};

/**
 * ¿El archivo ya migró a getTenantDb? Sí si ya no importa `@/lib/platform/db` ni el viejo supabase/admin, o si
 * llama a getTenantDb (parser, no regex). Un archivo que no se puede leer cuenta como no migrado (lo atrapa `stale`).
 */
export function isMigratedFile(file: string, root: string = REPO_ROOT): boolean {
  const abs = path.join(root, file);
  if (!fs.existsSync(abs)) return false;
  const code = fs.readFileSync(abs, "utf8");
  const kinds = scanSource(file, code).map((u) => u.kind);
  if (!kinds.includes("import-platform-db") && !kinds.includes("import-supabase-admin")) return true;
  const sf = ts.createSourceFile(abs, code, ts.ScriptTarget.Latest, true, scriptKind(abs));
  let uses = false;
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && n.text === "getTenantDb") uses = true;
    if (!uses) ts.forEachChild(n, visit);
  };
  visit(sf);
  return uses;
}

/** Compara el inventario con los casos y los pendientes declarados. Todo vacío = cobertura completa. */
export function inventoryProblems(
  entrypoints: readonly AppEntrypoint[],
  cases: Record<string, { kind: string; reason?: string }>,
  pending: Record<string, number>,
  currentTask: number,
  allowedTasks: readonly number[],
  migrated: (file: string) => boolean = isMigratedFile,
): InventoryProblems {
  const ids = new Set(entrypoints.map((e) => e.id));
  const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
  const fileOf = new Map(entrypoints.map((e) => [e.id, e.file]));
  const declared = [...new Set([...Object.keys(cases), ...Object.keys(pending)])].sort();
  return {
    missing: entrypoints.filter((e) => !has(cases, e.id) && !has(pending, e.id)).map((e) => e.id),
    stale: declared.filter((id) => !ids.has(id)),
    duplicated: Object.keys(cases).filter((id) => has(pending, id)).sort(),
    badTask: Object.entries(pending)
      .filter(([, t]) => !allowedTasks.includes(t))
      .map(([id]) => id),
    overdue: Object.entries(pending)
      .filter(([, t]) => allowedTasks.includes(t) && t <= currentTask)
      .map(([id]) => id),
    noReason: Object.entries(cases)
      .filter(([, c]) => (c.kind === "public" || c.kind === "platform" || c.kind === "fixed-tenant") && !(c.reason && c.reason.trim().length >= 20))
      .map(([id]) => id),
    migratedNoCase: Object.entries(pending)
      .filter(([id]) => !has(cases, id) && fileOf.has(id) && migrated(fileOf.get(id)!))
      .map(([id]) => id),
  };
}

/** Funciones de autorización por sesión: un archivo clasificado `public` no puede importarlas (no sería público). */
export const SESSION_GUARDS: ReadonlySet<string> = new Set(["requireUser", "requirePermission", "requireStaff"]);
/** Palabras que nombran el mecanismo que protege un entrypoint sin sesión (firma, secreto, token, límite de intentos…). */
export const PROTECTION_WORDS = /firma|signature|secret|token|rate[ -]?limit|l[ií]mite|throttle|hmac|captcha/i;
export const MIN_PUBLIC_REASON = 40;
const UNAUTH_ROUTES = /^src\/app\/api\/(?:webhooks|cron)\//;

/** Nombres que un archivo importa (`import { a as b } from` cuenta `a`) o reexporta de otro módulo. */
export function importedNames(file: string, root: string = REPO_ROOT): string[] {
  const abs = path.join(root, file);
  if (!fs.existsSync(abs)) return [];
  const sf = ts.createSourceFile(abs, fs.readFileSync(abs, "utf8"), ts.ScriptTarget.Latest, true, scriptKind(abs));
  const names: string[] = [];
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && st.importClause) {
      if (st.importClause.name) names.push(st.importClause.name.text);
      const nb = st.importClause.namedBindings;
      if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) names.push((el.propertyName ?? el.name).text);
      if (nb && ts.isNamespaceImport(nb)) names.push(nb.name.text);
    } else if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause)) {
      for (const el of st.exportClause.elements) names.push((el.propertyName ?? el.name).text);
    }
  }
  return names;
}

export type ReasonProblems = {
  /** Entrypoints `public` cuyo archivo importa requireUser/requirePermission/requireStaff. */
  publicWithSession: string[];
  /** `public` y los webhooks/crons (cualquier clasificación sin caso real): razón corta o sin mecanismo de protección. */
  weakReason: string[];
};

/**
 * Clasificaciones sin sesión: un `public` no puede importar los guardas de sesión (si los necesita, no es público),
 * y la razón de todo `public` y de todo webhook/cron tiene que tener ≥ 40 caracteres y nombrar el mecanismo que lo protege.
 */
export function reasonProblems(
  entrypoints: readonly AppEntrypoint[],
  cases: Record<string, { kind: string; reason?: string }>,
  imports: (file: string) => string[] = (f) => importedNames(f),
): ReasonProblems {
  const out: ReasonProblems = { publicWithSession: [], weakReason: [] };
  for (const e of entrypoints) {
    const c = Object.prototype.hasOwnProperty.call(cases, e.id) ? cases[e.id] : undefined;
    if (!c) continue;
    const unauth = c.kind === "public" || (UNAUTH_ROUTES.test(e.file) && c.kind !== "by-id" && c.kind !== "no-id");
    if (c.kind === "public" && imports(e.file).some((n) => SESSION_GUARDS.has(n))) out.publicWithSession.push(e.id);
    if (unauth) {
      const r = (c.reason ?? "").trim();
      if (r.length < MIN_PUBLIC_REASON || !PROTECTION_WORDS.test(r)) out.weakReason.push(e.id);
    }
  }
  return out;
}
