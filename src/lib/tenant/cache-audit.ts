// Auditoría de cachés (spec §6.5): recorre el repo con el parser de TypeScript y marca todo uso de caché que pueda
// mezclar datos de dos ONG. Herramienta de test: no la importa código de la app (por eso `tenantCacheKey` vive en
// ./cache-key y acá solo se re-exporta). Trabaja sobre el AST: los comentarios y los strings no cuentan.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export { tenantCacheKey } from "./cache-key";

export type CacheRule =
  | "unstable_cache_sin_tenant"
  | "use_cache_sin_tenant"
  | "fetch_cache"
  | "isr"
  | "dynamic_estatico"
  | "static_params_con_datos_de_ong"
  | "cache_de_modulo"
  | "sin_clasificar";

export type CacheFinding = { file: string; line: number; rule: CacheRule };

export type CacheClass =
  /** React `cache()`: vive lo que dura un render; no se comparte entre requests. */
  | "por_request"
  /** Persiste entre requests, con el id de la ONG en la clave. */
  | "clave_con_tenant_id"
  /** Persiste entre requests, la clave es un Host (resuelve a una sola ONG). */
  | "clave_por_host"
  /** No contiene datos de ninguna ONG (justificado). */
  | "sin_datos_de_ong";

export type CacheEntry = { class: CacheClass; why: string; /** no lo detecta el parser: se anota a mano */ manual?: boolean };

/** Cachés de módulo admitidas (mapa de proceso). Clave: `archivo::nombre`. Todo lo demás es hallazgo `cache_de_modulo`. */
export const MODULE_CACHE_ALLOWLIST: Record<string, CacheEntry> = {
  "src/lib/tenant/host-cache.ts::hostCache": {
    class: "clave_por_host",
    why: "Host -> ONG resuelta; TTL corto, invalidable por ONG (invalidateTenant). Los Map están dentro de createHostCache.",
    manual: true,
  },
  "src/lib/tenant/db.ts::tokenCache": {
    class: "clave_con_tenant_id",
    why: "Un token de servicio por ONG (clave = tenantId); compara también el secreto vigente.",
  },
  "src/lib/tenant/db.ts::activeCache": {
    class: "clave_con_tenant_id",
    why: "tenant_is_active por ONG (clave = tenantId), 10 s, solo guarda 'activa'.",
  },
  "src/lib/portal/store.ts::gateCache": {
    class: "clave_con_tenant_id",
    why: "Estado de la compuerta del portal por ONG (clave = tenantId), 10 s: modo, capacidad y hashes de tokens. Se invalida al guardar o liberar en esa ONG.",
  },
  "src/lib/usage/quotas.ts::storageCache": {
    class: "clave_con_tenant_id",
    why: "storage_bytes por ONG (clave = tenantId), 60 s; se invalida al subir o borrar archivos de esa ONG.",
  },
  "src/lib/tenant/storage.ts::activeCache": {
    class: "clave_con_tenant_id",
    why: "tenant_is_active por ONG (clave = tenantId), 10 s, solo guarda 'activa'.",
  },
  "src/lib/domains/service.ts::lastCheck": {
    class: "clave_con_tenant_id",
    why: "Throttle de 'Verificar ahora' (1 por minuto): clave = tenantId:domainId, solo guarda una marca de tiempo; acotado a 5000 entradas.",
  },
  "src/lib/domains/service.ts::devProvider": {
    class: "clave_por_host",
    why: "Proveedor de dominios falso (en memoria) SOLO para desarrollo y tests: la clave es el hostname (único global, de una sola ONG). defaultDomainDeps nunca lo asigna en producción, donde usa Vercel sin estado de módulo.",
  },
  "src/lib/integrations/service.ts::cache": {
    class: "clave_con_tenant_id",
    why: "Secretos descifrados de integraciones por (tenantId, proveedor), 15 s; se invalida al guardar, desconectar o rotar la clave.",
  },
  "src/lib/platform/tenants.ts::siteBaseCache": {
    class: "clave_con_tenant_id",
    why: "Base pública (https://host) por ONG (clave = tenantId), 30 s; no guarda errores de base ni se usa con clientes inyectados.",
  },
  "src/lib/platform/alerts.ts::raised": {
    class: "clave_con_tenant_id",
    why: "Claves de dedupe ya levantadas en este proceso (`tipo:tenantId:día[:alcance]`, vencen al minuto y se limpian al resolver la alerta, tope 500; solo se guardan tras confirmar la base); solo evita llamar a la base en cada evento, no guarda datos de la ONG ni cambia lo que se muestra.",
  },
  "src/lib/integrations/service.ts::generations": {
    class: "clave_con_tenant_id",
    why: "Contador de invalidaciones por ONG (clave = tenantId); no guarda datos, solo evita que una lectura en vuelo repueble el caché con un valor viejo.",
  },
  "src/lib/integrations/service.ts::globalGeneration": {
    class: "sin_datos_de_ong",
    why: "Contador numérico de borrados totales del caché de integraciones; no guarda datos de ninguna ONG.",
  },
  "src/components/publico/landing/smooth-scroll.tsx::lenisRef": {
    class: "sin_datos_de_ong",
    why: "Componente de cliente: referencia a la instancia de Lenis (scroll). No guarda datos.",
  },
  "src/lib/identity/throttle.ts::failureCalls": {
    class: "sin_datos_de_ong",
    why: "Contador de llamadas para espaciar la limpieza de intentos fallidos; no guarda datos ni claves de ninguna ONG.",
  },
  "src/lib/publico/anti-abuso.ts::avisoPepperEmitido": {
    class: "sin_datos_de_ong",
    why: "Bandera booleana para loguear una sola vez la falta del pepper; no guarda datos de ONG.",
  },
  "src/lib/use-persistent.ts::listeners": {
    class: "sin_datos_de_ong",
    why: "Hook de cliente: suscriptores de localStorage del navegador; no existe en el servidor.",
  },
  "src/components/admin/leads/lead-drawer.tsx::drawerCache": {
    class: "sin_datos_de_ong",
    why: "Componente de cliente: vive en la pestaña de un navegador, que tiene una sola sesión y un solo Host (una ONG); no existe en el servidor.",
  },
  "src/lib/ui/flush-sound.ts::ctx": {
    class: "sin_datos_de_ong",
    why: "Contexto de audio del navegador (Web Audio): solo existe en la pestaña del cliente y no guarda datos de ninguna ONG.",
  },
};

/** Usos de React `cache()` y otros. Clave: `archivo::nombre`. Un uso nuevo sin entrada acá es hallazgo `sin_clasificar`. */
export const CACHE_CLASSIFICATION: Record<string, CacheEntry> = {
  "src/lib/tenant/current.ts::getTenant": {
    class: "por_request",
    why: "Sin argumentos: lee el header firmado del request actual; React cache() dura un render.",
  },
  "src/lib/tenant/current.ts::getOngTenant": { class: "por_request", why: "Envuelve getTenant; por render." },
  "src/lib/auth/roles.ts::checkSession": { class: "por_request", why: "Sesión del request actual; por render." },
  "src/lib/auth/roles.ts::requireUser": { class: "por_request", why: "Usuario del request actual; por render." },
  "src/lib/auth/roles.ts::getProfile": {
    class: "por_request",
    why: "Por render; además lleva tenantId como argumento (parte de la clave de React cache).",
  },
  "src/lib/site-copy/public.ts::getSiteCopy": {
    class: "por_request",
    why:
      "cache() sin argumentos: la ONG sale de requestTenantDb() (header firmado del request). React cache() se descarta al " +
      "terminar el render, así que no hay entrada compartida entre requests ni entre ONG.",
  },
  "src/lib/brand/branding.ts::getBranding": {
    class: "por_request",
    why:
      "cache() sin argumentos: la ONG sale de getTenant() (header firmado del request) y se lee con getTenantDb(tenant.id). " +
      "React cache() se descarta al terminar el render: no hay entrada compartida entre requests ni entre ONG.",
  },
};

const SKIP_FILE = /\.(test|spec)\.[tj]sx?$|(^|\/)testing\//;
const ONG_DATA_MODULE = /^@\/lib\/(catalogo|site-copy|landing|org)(\/|$)/;
const ONG_DATA_NAME = /^(getTenant\w*|getOngTenant|requestTenantDb)$/;
const SAFE_FETCH_CACHE = new Set(["force-no-store", "only-no-store", "default-no-store"]);

export type CacheItem = {
  file: string;
  line: number;
  kind: "react_cache" | "module_state" | "unstable_cache" | "use_cache" | "force_dynamic" | "generate_static_params";
  name: string;
};

type Scan = { findings: CacheFinding[]; items: CacheItem[] };

const isFn = (n: ts.Node): n is ts.FunctionLikeDeclaration =>
  ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);

const strOf = (n: ts.Node | undefined): string | null =>
  n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null;

const isCallTo = (n: ts.Node | undefined, name: string): n is ts.CallExpression =>
  !!n && ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name;

function containsTenantKey(node: ts.Node): boolean {
  let found = false;
  const visit = (n: ts.Node) => {
    if (found) return;
    if (isCallTo(n, "tenantCacheKey")) found = true;
    else ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

function enclosingScope(n: ts.Node, sf: ts.SourceFile): ts.Node {
  for (let p: ts.Node | undefined = n.parent; p; p = p.parent) if (isFn(p)) return p;
  return sf;
}

function directiveUseCache(stmts: readonly ts.Statement[]): ts.Statement | null {
  for (const s of stmts) {
    if (!ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression)) return null;
    if (s.expression.text.startsWith("use cache")) return s;
  }
  return null;
}

function scan(src: string, file: string): Scan {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const findings: CacheFinding[] = [];
  const items: CacheItem[] = [];
  const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const flag = (n: ts.Node, rule: CacheRule) => findings.push({ file, line: lineOf(n), rule });
  const item = (n: ts.Node, kind: CacheItem["kind"], name: string) => items.push({ file, line: lineOf(n), kind, name });

  // Imports: cuál es el `cache` de React y si el archivo toca datos de una ONG.
  const reactCache = new Set<string>();
  let reactNs: string | null = null;
  let touchesOngData = false;
  for (const s of sf.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) continue;
    const mod = s.moduleSpecifier.text;
    if (ONG_DATA_MODULE.test(mod)) touchesOngData = true;
    const nb = s.importClause?.namedBindings;
    if (mod === "react") {
      if (s.importClause?.name) reactNs = s.importClause.name.text;
      if (nb && ts.isNamespaceImport(nb)) reactNs = nb.name.text;
    }
    if (nb && ts.isNamedImports(nb)) {
      for (const el of nb.elements) {
        const imported = (el.propertyName ?? el.name).text;
        if (mod === "react" && imported === "cache") reactCache.add(el.name.text);
        if (ONG_DATA_NAME.test(imported)) touchesOngData = true;
      }
    }
  }

  const declName = (n: ts.Node): string => {
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
      if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
      if (isFn(p) || ts.isSourceFile(p)) break;
    }
    return "(anónimo)";
  };

  const hasExport = (s: ts.VariableStatement | ts.FunctionDeclaration) => !!ts.getModifiers(s)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

  // 'use cache' a nivel de archivo o de función.
  const fileDirective = directiveUseCache(sf.statements);
  if (fileDirective) {
    item(fileDirective, "use_cache", "(archivo)");
    if (!containsTenantKey(sf)) flag(fileDirective, "use_cache_sin_tenant");
  }

  const visit = (n: ts.Node) => {
    if (isFn(n) && n.body && ts.isBlock(n.body)) {
      const d = directiveUseCache(n.body.statements);
      if (d) {
        item(d, "use_cache", declName(n));
        if (!containsTenantKey(n.body)) flag(d, "use_cache_sin_tenant");
      }
    }
    if (ts.isCallExpression(n)) {
      const callee = n.expression;
      if (ts.isIdentifier(callee)) {
        const name = callee.text;
        if (name === "unstable_cache") {
          if (isCallTo(n.arguments[1], "tenantCacheKey")) item(n, "unstable_cache", declName(n));
          else flag(n, "unstable_cache_sin_tenant");
        } else if (name === "cacheTag" || name === "cacheLife") {
          if (!containsTenantKey(enclosingScope(n, sf))) flag(n, "use_cache_sin_tenant");
        } else if (name === "fetch" || name === "cache") {
          if (name === "cache" && reactCache.has("cache")) item(n, "react_cache", declName(n));
          if (name === "fetch") checkFetch(n);
        } else if (reactCache.has(name)) {
          item(n, "react_cache", declName(n));
        }
      } else if (ts.isPropertyAccessExpression(callee)) {
        if (ts.isIdentifier(callee.expression) && callee.expression.text === reactNs && callee.name.text === "cache") item(n, "react_cache", declName(n));
        if (callee.name.text === "fetch" && ts.isIdentifier(callee.expression) && callee.expression.text === "globalThis") checkFetch(n);
      }
    }
    ts.forEachChild(n, visit);
  };

  function checkFetch(call: ts.CallExpression) {
    const init = call.arguments[1];
    if (!init || !ts.isObjectLiteralExpression(init)) return;
    for (const p of init.properties) {
      if (!ts.isPropertyAssignment(p)) continue;
      const key = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : "";
      if (key === "cache" && strOf(p.initializer) === "force-cache") flag(p, "fetch_cache");
      if (key === "next" && ts.isObjectLiteralExpression(p.initializer)) {
        for (const q of p.initializer.properties) {
          if (!ts.isPropertyAssignment(q) || !ts.isIdentifier(q.name) || q.name.text !== "revalidate") continue;
          if (!(ts.isNumericLiteral(q.initializer) && q.initializer.text === "0")) flag(q, "fetch_cache");
        }
      }
    }
  }
  visit(sf);

  // Exports de segmento y estado de módulo (solo nivel superior).
  for (const s of sf.statements) {
    if (ts.isFunctionDeclaration(s) && s.name?.text === "generateStaticParams" && hasExport(s)) {
      item(s, "generate_static_params", "generateStaticParams");
      if (touchesOngData) flag(s, "static_params_con_datos_de_ong");
    }
    if (!ts.isVariableStatement(s)) continue;
    const isConst = !!(s.declarationList.flags & ts.NodeFlags.Const);
    for (const d of s.declarationList.declarations) {
      if (!ts.isIdentifier(d.name)) continue;
      const name = d.name.text;
      const init = d.initializer;
      if (hasExport(s)) {
        if (name === "generateStaticParams") {
          item(d, "generate_static_params", name);
          if (touchesOngData) flag(d, "static_params_con_datos_de_ong");
        }
        if (name === "revalidate" && !(init && ts.isNumericLiteral(init) && init.text === "0")) flag(d, "isr");
        if (name === "dynamic") {
          if (strOf(init) === "force-dynamic") item(d, "force_dynamic", name);
          else flag(d, "dynamic_estatico");
        }
        if (name === "fetchCache" && !SAFE_FETCH_CACHE.has(strOf(init) ?? "")) flag(d, "fetch_cache");
      }
      // Estado mutable de módulo: `let`, o Map/WeakMap/Set vacíos (se llenan después = caché).
      const emptyCollection =
        !!init &&
        ts.isNewExpression(init) &&
        ts.isIdentifier(init.expression) &&
        /^(Map|WeakMap|Set|WeakSet)$/.test(init.expression.text) &&
        (init.arguments?.length ?? 0) === 0;
      if (!isConst || emptyCollection) {
        item(d, "module_state", name);
        if (!MODULE_CACHE_ALLOWLIST[`${file}::${name}`]) flag(d, "cache_de_modulo");
      }
    }
  }
  return { findings, items };
}

/** Hallazgos de las reglas 1 a 6 sobre un fuente. `file` decide el tipo de script (.tsx) y la lista blanca. */
export function auditSource(src: string, file = "src/lib/x.ts"): CacheFinding[] {
  return scan(src, file).findings;
}

function listFiles(root: string, out: string[] = []): string[] {
  if (!fs.existsSync(root)) return out;
  const st = fs.statSync(root);
  if (st.isFile()) {
    if (/\.[tj]sx?$/.test(root) && !SKIP_FILE.test(root.split(path.sep).join("/"))) out.push(root);
    return out;
  }
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    listFiles(path.join(root, e.name), out);
  }
  return out;
}

export type InventoryRow = CacheItem & { class: CacheClass | "dinamica" | "sin_clasificar"; why: string };

/** Inventario de todos los usos de caché de los `roots`, con su clasificación. Rutas relativas al cwd, con `/`. */
export function inventoryCaches(roots: string[]): InventoryRow[] {
  const rows: InventoryRow[] = [];
  for (const root of roots) {
    for (const abs of listFiles(root)) {
      const file = path.relative(process.cwd(), abs).split(path.sep).join("/");
      for (const it of scan(fs.readFileSync(abs, "utf8"), file).items) {
        const key = `${file}::${it.name}`;
        let c: CacheEntry | undefined;
        if (it.kind === "module_state") c = MODULE_CACHE_ALLOWLIST[key];
        else if (it.kind === "react_cache") c = CACHE_CLASSIFICATION[key];
        else if (it.kind === "unstable_cache" || it.kind === "use_cache") c = { class: "clave_con_tenant_id", why: "tenantCacheKey(...) en la clave" };
        else if (it.kind === "force_dynamic") c = undefined;
        else c = CACHE_CLASSIFICATION[key];
        if (it.kind === "force_dynamic") rows.push({ ...it, class: "dinamica", why: "force-dynamic: sin caché ni prerender" });
        else rows.push({ ...it, class: c?.class ?? "sin_clasificar", why: c?.why ?? "" });
      }
    }
  }
  return rows;
}

/** Reglas 1 a 6 sobre todo el árbol, más los usos de caché que nadie clasificó (`sin_clasificar`). */
export function auditCaches(roots: string[]): CacheFinding[] {
  const out: CacheFinding[] = [];
  for (const root of roots) {
    for (const abs of listFiles(root)) {
      const file = path.relative(process.cwd(), abs).split(path.sep).join("/");
      out.push(...scan(fs.readFileSync(abs, "utf8"), file).findings);
    }
  }
  for (const r of inventoryCaches(roots)) if (r.class === "sin_clasificar") out.push({ file: r.file, line: r.line, rule: "sin_clasificar" });
  return out;
}
