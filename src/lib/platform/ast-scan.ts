// Escáner de usos de service_role con la API del compilador de TypeScript (§6.3.3).
// Herramienta de test: no la importa código de la app. Trabaja sobre el AST, no con regex,
// así que los comentarios no cuentan y los alias, re-exports, require e import() sí.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export type ServiceRoleUsageKind =
  | "import-platform-db"
  | "import-supabase-admin"
  | "service-key"
  | "jwt-secret"
  | "raw-createClient"
  // __defineGetter__ y compañía: permiten meter un getter en un objeto ajeno y obtener el `this` real
  // saltándose un Proxy (así se escapaba el builder de getTenantDb). Prohibidos en todo src/.
  | "legacy-accessor";

export type ServiceRoleUsage = { file: string; kind: ServiceRoleUsageKind };

// Módulos vigilados, como ruta del repo sin extensión.
// Map y no objeto: así "toString" o "constructor" no matchean por el prototipo.
const WATCHED_MODULES = new Map<string, ServiceRoleUsageKind>([
  ["src/lib/platform/db", "import-platform-db"],
  ["src/lib/supabase/admin", "import-supabase-admin"],
]);
const SUPABASE_JS = "@supabase/supabase-js";
const SECRETS = new Map<string, ServiceRoleUsageKind>([
  ["SUPABASE_SERVICE_ROLE_KEY", "service-key"],
  ["SUPABASE_JWT_SECRET", "jwt-secret"],
]);

const LEGACY_ACCESSORS = ["__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"];

const SOURCE_EXT = /\.(?:[cm]?[jt]sx?)$/;
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "coverage", "dist"]);

// Este mismo archivo contiene los nombres que busca; no usa service_role.
const SCANNER_FILE = "src/lib/platform/ast-scan.ts";

/** Tests y supabase/tests/** quedan afuera: mockean o arman clientes a propósito. */
function isExcluded(file: string): boolean {
  return file === SCANNER_FILE || /\.test\.[cm]?[jt]sx?$/.test(file) || file.startsWith("supabase/tests/");
}

/** Pasa un especificador de módulo a ruta del repo sin extensión ni /index (o null si es un paquete). */
function toRepoModule(spec: string, fromFile: string): string | null {
  let p: string;
  if (spec.startsWith("@/")) p = path.posix.join("src", spec.slice(2));
  else if (spec.startsWith(".")) p = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), spec));
  else return null;
  return p.replace(SOURCE_EXT, "").replace(/\/index$/, "");
}

/** Clasifica un especificador; `valueCreateClient` dice si el import trae createClient como valor. */
function classifySpecifier(spec: string, fromFile: string, valueCreateClient: boolean): ServiceRoleUsageKind | null {
  if (spec === SUPABASE_JS) return valueCreateClient ? "raw-createClient" : null;
  const mod = toRepoModule(spec, fromFile);
  return mod ? (WATCHED_MODULES.get(mod) ?? null) : null;
}

/** Une literales de texto concatenados con `+` (p. ej. "SUPABASE_" + "SERVICE_ROLE_KEY"). */
function foldString(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isParenthesizedExpression(node)) return foldString(node.expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const l = foldString(node.left);
    const r = foldString(node.right);
    return l !== null && r !== null ? l + r : null;
  }
  return null;
}

function moduleArg(call: ts.CallExpression): string | null {
  const a = call.arguments[0];
  return a && call.arguments.length >= 1 ? foldString(a) : null;
}

/** ¿El import trae createClient como valor? Namespace o default también, porque dan acceso a todo. */
function importBringsCreateClient(clause: ts.ImportClause | undefined): boolean {
  if (!clause || clause.isTypeOnly) return false;
  if (clause.name) return true;
  const nb = clause.namedBindings;
  if (!nb) return false;
  if (ts.isNamespaceImport(nb)) return true;
  return nb.elements.some((e) => !e.isTypeOnly && (e.propertyName ?? e.name).text === "createClient");
}

function exportBringsCreateClient(decl: ts.ExportDeclaration): boolean {
  if (decl.isTypeOnly) return false;
  const ec = decl.exportClause;
  if (!ec || ts.isNamespaceExport(ec)) return true; // export * / export * as x
  return ec.elements.some((e) => !e.isTypeOnly && (e.propertyName ?? e.name).text === "createClient");
}

/** Escanea un archivo en memoria. `file` es la ruta del repo (posix) para resolver imports relativos. */
export function scanSource(file: string, code: string): ServiceRoleUsage[] {
  const kind = /\.[cm]?tsx$|\.jsx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind);
  const found = new Set<ServiceRoleUsageKind>();
  const add = (k: ServiceRoleUsageKind | null) => k && found.add(k);

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      add(classifySpecifier(node.moduleSpecifier.text, file, importBringsCreateClient(node.importClause)));
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const s = foldString(node.moduleReference.expression);
      if (s !== null) add(classifySpecifier(s, file, !node.isTypeOnly));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      add(classifySpecifier(node.moduleSpecifier.text, file, exportBringsCreateClient(node)));
    } else if (ts.isCallExpression(node)) {
      // require("x") e import("x"): no se sabe qué se usa del módulo, así que cuenta como valor.
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if (isRequire || isDynamicImport) {
        const s = moduleArg(node);
        if (s !== null) add(classifySpecifier(s, file, true));
      }
    } else if (ts.isImportTypeNode(node)) {
      // typeof import("@/lib/supabase/admin"): también es una dependencia del módulo vigilado.
      const arg = node.argument;
      if (ts.isLiteralTypeNode(arg) && ts.isStringLiteral(arg.literal)) add(classifySpecifier(arg.literal.text, file, false));
    }

    // Nombres de secretos: identificadores (process.env.X, destructuring) y textos, incluso concatenados.
    if (ts.isIdentifier(node)) {
      add(SECRETS.get(node.text) ?? null);
      if (LEGACY_ACCESSORS.includes(node.text)) add("legacy-accessor");
    }
    const texts: string[] = [];
    if (ts.isBinaryExpression(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const folded = foldString(node);
      if (folded !== null) texts.push(folded);
    } else if (ts.isTemplateExpression(node)) {
      texts.push(node.head.text, ...node.templateSpans.map((s) => s.literal.text));
    }
    for (const t of texts) {
      for (const [name, k] of SECRETS) if (t.includes(name)) add(k);
      if (LEGACY_ACCESSORS.some((n) => t.includes(n))) add("legacy-accessor");
    }

    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...found].map((k) => ({ file, kind: k }));
}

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

/**
 * Recorre `roots` (relativas a `baseDir`, por defecto el cwd) y devuelve un registro por archivo y tipo de uso.
 * Excluye `*.test.*` y `supabase/tests/**`. Las rutas salen relativas a `baseDir`, con `/`.
 */
export function scanServiceRoleUsage(roots: string[], baseDir: string = process.cwd()): ServiceRoleUsage[] {
  const files: string[] = [];
  for (const r of roots) walk(path.resolve(baseDir, r), baseDir, files);
  return files
    .filter((f) => !isExcluded(f))
    .sort()
    .flatMap((f) => scanSource(f, fs.readFileSync(path.join(baseDir, f), "utf8")));
}
