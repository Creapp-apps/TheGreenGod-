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
  // Un archivo de la app (no test) que importa un módulo de test (`*.test.*`) o de `testing/`: arrastra mocks y
  // fábricas de clientes a producción.
  | "import-test-module"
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

// Este mismo archivo contiene los nombres de los secretos; se escanea igual (imports, createClient), pero se omite
// solo su chequeo de nombres.
const SCANNER_FILE = "src/lib/platform/ast-scan.ts";

const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;
/** Módulo de test: `*.test.*` o cualquier tramo `testing/` de la ruta. */
const TEST_MODULE = /(?:\.test(?:\.[cm]?[jt]sx?)?$|(?:^|\/)testing(?:\/|$))/;

/** Tests y supabase/tests/** quedan afuera: mockean o arman clientes a propósito. */
function isExcluded(file: string): boolean {
  return TEST_FILE.test(file) || file.startsWith("supabase/tests/");
}

/** El archivo es infraestructura de tests (vive en un `testing/`): puede importar otros módulos de test. */
function isTestInfra(file: string): boolean {
  return /(?:^|\/)testing\//.test(file);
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
  // También los subpaths (`@supabase/supabase-js/dist/...`): exponen el mismo createClient.
  if (spec === SUPABASE_JS || spec.startsWith(`${SUPABASE_JS}/`)) return valueCreateClient ? "raw-createClient" : null;
  const mod = toRepoModule(spec, fromFile);
  if (!mod) return null;
  const watched = WATCHED_MODULES.get(mod);
  if (watched) return watched;
  return !isTestInfra(fromFile) && TEST_MODULE.test(mod) ? "import-test-module" : null;
}

/** Une literales de texto concatenados con `+` o interpolados (`SUPABASE_${"SERVICE_ROLE"}_KEY`). */
function foldString(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    let out = node.head.text;
    for (const span of node.templateSpans) {
      const v = foldString(span.expression);
      if (v === null) return null;
      out += v + span.literal.text;
    }
    return out;
  }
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
      // vi.mock("x") / vi.doMock / vi.importActual / jest.mock...: también nombran el módulo (un test que mockea
      // supabase/admin sigue dependiendo de un módulo que ya no existe).
      const isMockCall =
        ts.isPropertyAccessExpression(node.expression) &&
        ["mock", "doMock", "unmock", "importActual", "importMock", "requireActual", "requireMock"].includes(node.expression.name.text);
      if (isRequire || isDynamicImport || isMockCall) {
        const s = moduleArg(node);
        if (s !== null) add(classifySpecifier(s, file, true));
      }
    } else if (ts.isImportTypeNode(node)) {
      // typeof import("@/lib/supabase/admin"): también es una dependencia del módulo vigilado.
      const arg = node.argument;
      if (ts.isLiteralTypeNode(arg) && ts.isStringLiteral(arg.literal)) add(classifySpecifier(arg.literal.text, file, false));
    }

    // Nombres de secretos: identificadores (process.env.X, destructuring) y textos, incluso concatenados.
    // El escáner no se chequea a sí mismo acá: su propia lista de nombres no es un uso.
    if (file === SCANNER_FILE) {
      ts.forEachChild(node, visit);
      return;
    }
    if (ts.isIdentifier(node)) {
      add(SECRETS.get(node.text) ?? null);
      if (LEGACY_ACCESSORS.includes(node.text)) add("legacy-accessor");
    }
    const texts: string[] = [];
    if (ts.isBinaryExpression(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
      const folded = foldString(node);
      if (folded !== null) texts.push(folded);
      // Plantilla con partes que no son literales: se mira cada trozo fijo por separado.
      if (ts.isTemplateExpression(node)) texts.push(node.head.text, ...node.templateSpans.map((s) => s.literal.text));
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
 * Excluye `*.test.*` y `supabase/tests/**` (salvo `includeTests`); el escáner mismo se escanea (solo omite su chequeo de nombres de secretos). Las rutas salen relativas a `baseDir`, con `/`.
 */
export function scanServiceRoleUsage(
  roots: string[],
  baseDir: string = process.cwd(),
  opts: { includeTests?: boolean } = {},
): ServiceRoleUsage[] {
  const files: string[] = [];
  for (const r of roots) walk(path.resolve(baseDir, r), baseDir, files);
  return files
    .filter((f) => opts.includeTests || !isExcluded(f))
    .sort()
    .flatMap((f) => scanSource(f, fs.readFileSync(path.join(baseDir, f), "utf8")));
}

/**
 * Exports de `files` cuyo tipo es el cliente crudo de supabase-js, o una función/objeto que lo devuelve (hasta 3
 * niveles, con Promise desenvuelta). Crudo = tiene `rpc` y `from` y además `auth` o `storage` (un TenantDb solo
 * tiene `from`). Usa el verificador de tipos con el tsconfig del repo; `virtual` suma archivos en memoria (para
 * los tests del propio escáner). Devuelve `archivo#export`.
 */
export function findRawClientExports(files: string[], baseDir: string = process.cwd(), virtual: Record<string, string> = {}): string[] {
  const cfgPath = path.join(baseDir, "tsconfig.json");
  const cfg = ts.parseJsonConfigFileContent(ts.readConfigFile(cfgPath, ts.sys.readFile).config, ts.sys, baseDir);
  const abs = (f: string) => path.resolve(baseDir, f);
  const virt = new Map(Object.entries(virtual).map(([f, c]) => [abs(f), c]));
  const host = ts.createCompilerHost({ ...cfg.options, noEmit: true, incremental: false });
  const realExists = host.fileExists.bind(host);
  const realRead = host.readFile.bind(host);
  const realSource = host.getSourceFile.bind(host);
  host.fileExists = (f) => virt.has(path.resolve(f)) || realExists(f);
  host.readFile = (f) => virt.get(path.resolve(f)) ?? realRead(f);
  host.getSourceFile = (f, lang, ...rest) => {
    const v = virt.get(path.resolve(f));
    return v !== undefined ? ts.createSourceFile(f, v, lang, true) : realSource(f, lang, ...rest);
  };
  const roots = [...files.map(abs), ...virt.keys()].filter((f, i, a) => a.indexOf(f) === i);
  const program = ts.createProgram({ rootNames: roots, options: { ...cfg.options, noEmit: true, incremental: false }, host });
  const checker = program.getTypeChecker();

  const isRaw = (t: ts.Type): boolean =>
    !!t.getProperty("rpc") && !!t.getProperty("from") && (!!t.getProperty("auth") || !!t.getProperty("storage"));

  const leaks = (t: ts.Type, depth: number, seen: Set<ts.Type>): boolean => {
    if (seen.has(t) || depth > 3) return false;
    seen.add(t);
    if (t.isUnionOrIntersection()) return t.types.some((x) => leaks(x, depth, seen));
    if (isRaw(t)) return true;
    for (const sig of t.getCallSignatures()) {
      const ret = sig.getReturnType();
      if (leaks(ret, depth + 1, seen)) return true;
      const awaited = checker.getAwaitedType(ret);
      if (awaited && leaks(awaited, depth + 1, seen)) return true;
    }
    // objetos y clases: sus propiedades (métodos incluidos)
    if (t.flags & ts.TypeFlags.Object) {
      for (const prop of t.getProperties()) {
        const decl = prop.valueDeclaration ?? prop.declarations?.[0];
        if (!decl) continue;
        if (leaks(checker.getTypeOfSymbolAtLocation(prop, decl), depth + 1, seen)) return true;
      }
    }
    return false;
  };

  const out: string[] = [];
  for (const f of roots) {
    const sf = program.getSourceFile(f);
    const mod = sf && checker.getSymbolAtLocation(sf);
    if (!sf || !mod) continue;
    for (const ex of checker.getExportsOfModule(mod)) {
      const resolved = ex.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(ex) : ex;
      const decl = resolved.valueDeclaration ?? resolved.declarations?.[0];
      if (!decl || !(resolved.flags & ts.SymbolFlags.Value)) continue; // tipos puros no filtran nada
      if (leaks(checker.getTypeOfSymbolAtLocation(resolved, decl), 0, new Set())) out.push(`${path.relative(baseDir, f).split(path.sep).join("/")}#${ex.name}`);
    }
  }
  return out.sort();
}
