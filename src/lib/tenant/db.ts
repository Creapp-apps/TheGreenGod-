import "server-only";
import { createHmac } from "node:crypto";
import { createClient, type PostgrestQueryBuilder, type SupabaseClient } from "@supabase/supabase-js";
import { createPlatformClient } from "@/lib/platform/db";
import type { Database } from "@/types/database.types";
import { PLATFORM_TENANT_ID } from "./constants";

/**
 * Cliente de datos de UNA ONG (§6.3, §20 Q-B). Dos implementaciones tras la misma interfaz:
 * - plan A (`jwt`): cliente con la clave anónima y un JWT HS256 de 30 s con `role = tenant_service` y claim
 *   `tenant_id`. PostgREST adopta el rol y la RLS de la base aísla (políticas `tenant_service_<comando>`, 0040: solo
 *   los comandos que usa el código, ver supabase/tests/isolation/tenant-service-grants.json).
 * - plan B (`filter`): cliente de plataforma envuelto; agrega `tenant_id=eq.<ONG>` a select/update/delete.
 * En los dos, insert/upsert llevan `tenant_id` de la ONG en cada fila y lanzan si una fila trae otro.
 * Falla cerrado: sin TENANT_DB_MODE válido, sin secreto, o con tenant inválido o `_platform` → lanza.
 * Nunca cae a service_role sin filtro ni cambia de plan sola.
 *
 * El `tenantId` sale SOLO de getTenant()/getOngTenant() o de la sesión verificada, nunca de input del usuario.
 * Este archivo está en la lista blanca de service_role (src/lib/platform/allowlist.ts) y no exporta el cliente crudo.
 */

type Tables = Database["public"]["Tables"];
type WithTenantId = { [K in keyof Tables]: Tables[K]["Row"] extends { tenant_id: string } ? K : never }[keyof Tables];

/** Tablas de plataforma o sin política para tenant_service: no se tocan con getTenantDb. */
type NotTenantDb =
  | "tenants"
  | "tenant_domains"
  | "tenant_slug_redirects"
  | "tenant_integrations"
  | "tenant_usage_daily"
  | "tenant_limits"
  | "access_portal_config"
  | "access_entries"
  | "plans"
  | "platform_audit_log"
  | "platform_alerts"
  | "support_access_settings"
  | "support_access_grants"
  | "tenant_users"
  | "platform_admins"
  | "password_resets"
  | "login_throttle"
  // contador interno por ONG: sin política para tenant_service (lo usan funciones SQL, no la app)
  | "tenant_counters";

/** Tablas de ONG que se pueden usar con getTenantDb (sale del tipo generado: las que tienen `tenant_id`). */
export type TenantTable = Exclude<WithTenantId, NotTenantDb>;

// Record: TypeScript exige que estén TODAS las de TenantTable y ninguna más. Si se agrega una tabla con
// tenant_id y no se suma acá (o a NotTenantDb), `tsc` falla.
const TENANT_TABLE_RECORD: Record<TenantTable, true> = {
  accounting_accounts: true,
  appointments: true,
  asociacion_borradores: true,
  business_settings: true,
  case_events: true,
  clinical_admissions: true,
  clinical_documents: true,
  clinical_evolutions: true,
  clinical_templates: true,
  consents: true,
  contacts: true,
  conversations: true,
  dispensations: true,
  doctor_availability: true,
  doctor_time_off: true,
  doctors: true,
  donations: true,
  finance_accounts: true,
  finance_categories: true,
  finance_movements: true,
  lead_events: true,
  leads: true,
  mcp_audit: true,
  mcp_connections: true,
  lead_firmas: true,
  mcp_proposals: true,
  mcp_settings: true,
  member_onboarding: true,
  member_payments: true,
  members: true,
  messages: true,
  org_documents: true,
  panel_activity: true,
  patient_login_codes: true,
  patient_order_items: true,
  patient_orders: true,
  profiles: true,
  public_submissions: true,
  purchase_items: true,
  purchases: true,
  reconciliations: true,
  reprocann_cases: true,
  statement_imports: true,
  statement_lines: true,
  stock_movements: true,
  strains: true,
  suppliers: true,
  supplies: true,
  tenant_branding: true,
};

/** Lista de las tablas de ONG permitidas (para tests y guardias). */
export const TENANT_TABLES: readonly TenantTable[] = Object.freeze(Object.keys(TENANT_TABLE_RECORD) as TenantTable[]);
const TENANT_TABLE_SET: ReadonlySet<string> = new Set(TENANT_TABLES);

/**
 * Tablas cuya clave primaria incluye tenant_id (relevado con pg_constraint). Un upsert sin `onConflict` usa la
 * clave primaria: en estas el conflicto nunca puede caer en una fila de otra ONG.
 */
const TENANT_PK_TABLES: ReadonlySet<string> = new Set(["business_settings", "tenant_branding"]);

// Versión de PostgREST del cliente tipado: el default de supabase-js (database.types.ts no trae __InternalSupabase).
// scopedDb recibe SupabaseClient<Database, ClientOptions>: si no coincidiera con SupabaseClient<Database>, tsc falla.
type ClientOptions = { PostgrestVersion: "12" };
/** Builder tipado de una tabla, el mismo tipo que devuelve `supabase.from(table)`. */
type FromResult<T extends TenantTable> = PostgrestQueryBuilder<ClientOptions, Database["public"], Tables[T], T>;

export type TenantDbMode = "jwt" | "filter";

export interface TenantDb {
  readonly tenantId: string;
  readonly mode: TenantDbMode;
  /** Sin rpc, storage, auth ni schema: agregarlos exige su propia tarea y sus tests. */
  from<T extends TenantTable>(table: T): FromResult<T>;
}

/** Vida del token del plan A. PostgREST acepta 30 s más de gracia: ventana total ≤ 60 s (§6.3). */
export const TENANT_TOKEN_TTL_SEC = 30;
/** Se firma un token nuevo cuando al actual le quedan 10 s o menos. */
export const TENANT_TOKEN_RENEW_SEC = 10;

// uuid en minúsculas: el mismo texto va en el filtro `eq.` y en el claim, y la base lo compara tal cual.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MIN_SECRET_LEN = 32;

function assertTenantId(tenantId: string): void {
  if (typeof tenantId !== "string" || !UUID.test(tenantId)) throw new Error("getTenantDb: tenant inválido");
  if (tenantId === PLATFORM_TENANT_ID) throw new Error("getTenantDb: _platform no es una ONG");
}

/** Plan elegido por TENANT_DB_MODE. Lanza si falta o no es `jwt`/`filter`: nunca hay un plan por defecto. */
export function tenantDbMode(env: Record<string, string | undefined> = process.env): TenantDbMode {
  const mode = env.TENANT_DB_MODE;
  if (mode === "jwt" || mode === "filter") return mode;
  throw new Error("getTenantDb: TENANT_DB_MODE debe ser 'jwt' o 'filter'");
}

function jwtSecret(explicit?: string): string {
  const secret = explicit ?? process.env.SUPABASE_JWT_SECRET;
  if (!secret || secret.length < MIN_SECRET_LEN) throw new Error("getTenantDb: falta SUPABASE_JWT_SECRET o es demasiado corto");
  return secret;
}

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

/** Firma el token y devuelve también su `exp`, calculado una sola vez (lo usa la caché de tokens). */
function signToken(tenantId: string, secret: string, nowMs: number): { token: string; exp: number } {
  assertTenantId(tenantId);
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + TENANT_TOKEN_TTL_SEC;
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ iat, exp, role: "tenant_service", tenant_id: tenantId });
  const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return { token: `${head}.${body}.${sig}`, exp };
}

/**
 * JWT HS256 de 30 s con `role = tenant_service` y claim de primer nivel `tenant_id` (spike S1).
 * Fuera de este archivo, SOLO para tests y para getTenantStorage (modo jwt, src/lib/tenant/storage.ts): la app
 * pide datos con getTenantDb y archivos con getTenantStorage, nunca un token.
 */
export function signTenantServiceToken(tenantId: string, opts: { now?: () => number; secret?: string } = {}): string {
  assertTenantId(tenantId);
  return signToken(tenantId, jwtSecret(opts.secret), (opts.now ?? Date.now)()).token;
}

// Un token por ONG, en memoria del proceso. Se compara también el secreto: si rota, se firma de nuevo.
const tokenCache = new Map<string, { token: string; exp: number; secret: string }>();

function currentToken(tenantId: string, secret: string): string {
  const now = Date.now();
  const hit = tokenCache.get(tenantId);
  if (hit && hit.secret === secret && hit.exp - Math.floor(now / 1000) > TENANT_TOKEN_RENEW_SEC) return hit.token;
  const { token, exp } = signToken(tenantId, secret, now);
  tokenCache.set(tenantId, { token, exp, secret });
  return token;
}

/** Plan A: clave anónima + JWT tenant_service, renovado en cada request si hace falta. */
function jwtClient(tenantId: string): SupabaseClient<Database> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url) throw new Error("getTenantDb: falta NEXT_PUBLIC_SUPABASE_URL");
  if (!anonKey) throw new Error("getTenantDb: falta NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const secret = jwtSecret();
  return createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      // supabase-js pone `Authorization: Bearer <anon>` si no hay sesión; acá se reemplaza siempre por el token.
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("Authorization", `Bearer ${currentToken(tenantId, secret)}`);
        return fetch(input, { ...init, headers });
      },
    },
  });
}

type Row = Record<string, unknown>;

/** Copia la fila a JSON plano (sin getters ni toJSON), exige que no traiga otra ONG y le pone la propia. */
function scopeRow(row: unknown, tenantId: string, fill: boolean): Row {
  if (row === null || typeof row !== "object" || Array.isArray(row)) throw new Error("getTenantDb: fila inválida");
  const plain = JSON.parse(JSON.stringify(row)) as unknown;
  if (plain === null || typeof plain !== "object" || Array.isArray(plain)) throw new Error("getTenantDb: fila inválida");
  const copy = plain as Row;
  if ("tenant_id" in copy && copy.tenant_id !== tenantId) throw new Error("getTenantDb: la fila trae otra ONG");
  if (fill) copy.tenant_id = tenantId;
  return copy;
}

function scopeRows(values: unknown, tenantId: string): Row | Row[] {
  if (Array.isArray(values)) return values.map((r) => scopeRow(r, tenantId, true));
  return scopeRow(values, tenantId, true);
}

/**
 * Un upsert actualiza la fila con la que choca. Si el conflicto es por una columna global (ej. `id`), esa fila
 * podría ser de otra ONG; en el plan B (service_role) la pisaría. Se exige que el conflicto incluya tenant_id
 * (o la clave primaria lo incluya) o `ignoreDuplicates`. Igual en los dos planes, para que cambiar de plan no
 * cambie qué código funciona.
 */
function assertSafeUpsert(table: string, opts: { onConflict?: string; ignoreDuplicates?: boolean } | undefined): void {
  if (opts?.ignoreDuplicates === true) return;
  const cols = opts?.onConflict?.split(",").map((c) => c.trim());
  const safe = cols ? cols.includes("tenant_id") : TENANT_PK_TABLES.has(table);
  if (!safe) throw new Error("getTenantDb: upsert con conflicto sin tenant_id");
}

// ── select: solo columnas y embebidos de tablas de ONG ───────────────────────────────────────────────────

type Views = Database["public"]["Views"];
// Record: tsc exige todas las tablas y vistas de public que NO son de getTenantDb. Un hint `!nombre` que nombre
// una de estas se rechaza (con un hint se puede pasar por una tabla intermedia).
const NON_TENANT_RELATIONS: Record<Exclude<keyof Tables | keyof Views, TenantTable>, true> = {
  tenants: true,
  tenant_domains: true,
  tenant_slug_redirects: true,
  tenant_integrations: true,
  tenant_usage_daily: true,
  tenant_limits: true,
  access_portal_config: true,
  access_entries: true,
  plans: true,
  platform_audit_log: true,
  platform_alerts: true,
  support_access_settings: true,
  support_access_grants: true,
  tenant_users: true,
  platform_admins: true,
  password_resets: true,
  login_throttle: true,
  tenant_counters: true,
  finance_account_balances: true,
  supply_stock: true,
};
const NON_TENANT_SET: ReadonlySet<string> = new Set(Object.keys(NON_TENANT_RELATIONS));
const AGGREGATES = new Set(["count", "sum", "avg", "min", "max"]);
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

const selectError = (why: string) => new Error(`getTenantDb: select no permitido (${why})`);

/**
 * Gramática permitida (lista blanca de caracteres): identificadores [A-Za-z0-9_], `*`, `,`, `(`, `)`, `:`
 * (alias) y `::` (cast), `!` (hint), `.` (agregados), `->` y `->>` (JSON). Los espacios se ignoran.
 * Cualquier otro carácter lanza: comillas dobles o simples, `\`, backticks, `%`, `;`, `&`, unicode…
 * Así una diferencia futura entre este parser y PostgREST (por ejemplo, cómo trata `\"` dentro de un nombre
 * entrecomillado) falla cerrada en vez de dejar pasar un embebido. Ningún select del repo usa comillas.
 */
const SELECT_CHARS = /^[A-Za-z0-9_*,():!.\->]*$/;

function tokenizeSelect(raw: string): string {
  const s = raw.replace(/\s+/g, "");
  if (!SELECT_CHARS.test(s)) throw selectError("carácter fuera de la gramática");
  // `-` y `>` solo como parte de `->` o `->>`
  if (/[->]/.test(s.replace(/->>?/g, ""))) throw selectError("`-` o `>` fuera de `->`/`->>`");
  return s;
}

/** Parte por comas de primer nivel (fuera de paréntesis). */
function splitTop(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")" && --depth < 0) throw selectError("paréntesis de más");
    if (ch === "," && depth === 0) {
      parts.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (depth !== 0) throw selectError("paréntesis sin cerrar");
  parts.push(cur);
  return parts;
}

/** Valida una lista de select: cada embebido debe ser una tabla de ONG, en cualquier nivel. */
function checkSelectList(list: string): void {
  for (const item of splitTop(list)) {
    if (item === "") throw selectError("columna vacía");
    const open = item.indexOf("(");
    if (open === -1) continue; // columna simple: `col`, `alias:col`, `col::tipo`, `data->>x`, `*`
    // el `)` que cierra este `(` es el último del ítem: splitTop ya garantizó que están balanceados
    const close = item.lastIndexOf(")");
    const head = item.slice(0, open);
    const inner = item.slice(open + 1, close);
    const rest = item.slice(close + 1);
    if (inner === "") {
      // agregado: `count()`, `alias:count()`, `amount.sum()`, con cast opcional `::int`
      const fn = head.slice(head.indexOf(":") + 1);
      const dot = fn.lastIndexOf(".");
      const name = dot === -1 ? fn : fn.slice(dot + 1);
      if (!AGGREGATES.has(name)) throw selectError("función desconocida");
      // `columna.count()`: lo anterior es un nombre simple. Con `!hint` (`tenants!inner.count()`) o más puntos
      // se podría contar una relación ajena a la ONG.
      if (dot !== -1 && !IDENT.test(fn.slice(0, dot))) throw selectError("agregado sobre algo que no es una columna");
      if (rest !== "" && !/^::[A-Za-z_][A-Za-z0-9_]*$/.test(rest)) throw selectError("cast inválido");
      continue;
    }
    if (rest !== "") throw selectError("texto después de un embebido");
    // embebido: [...][alias:]tabla[!hint]...(...)
    let rel = head.startsWith("...") ? head.slice(3) : head;
    const colon = rel.indexOf(":");
    if (colon !== -1) {
      if (!IDENT.test(rel.slice(0, colon))) throw selectError("alias inválido");
      rel = rel.slice(colon + 1);
    }
    const [name, ...hints] = rel.split("!");
    if (!name || !TENANT_TABLE_SET.has(name)) throw selectError("embebido fuera de las tablas de ONG");
    for (const h of hints) {
      if (!IDENT.test(h)) throw selectError("hint inválido");
      if (NON_TENANT_SET.has(h.toLowerCase())) throw selectError("hint por una tabla de plataforma");
    }
    checkSelectList(inner);
  }
}

/** Lanza si el select embebe una tabla que no es de ONG o se sale de la gramática. `undefined` = `*`. */
function assertSelect(columns: unknown): void {
  if (columns === undefined) return;
  if (typeof columns !== "string") throw selectError("no es texto");
  checkSelectList(tokenizeSelect(columns));
}

// ── Filtros, order, limit y range: referencias a relaciones ──────────────────────────────────────────────

const refError = (why: string) => new Error(`getTenantDb: referencia no permitida (${why})`);

/**
 * Columna de un filtro u order: `col`, `rel.col` (embebido) o con JSON `col->x->>y`. Las relaciones (todo lo
 * anterior al último `.`) deben ser tablas de ONG. PostgREST además exige que estén embebidas en el select
 * (PGRST108, verificado en local): esto es defensa en profundidad.
 */
function assertColumnRef(column: unknown): void {
  if (typeof column !== "string") throw refError("columna no es texto");
  const [path, ...json] = column.split(/->>?/);
  if (!/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/.test(path)) throw refError("columna fuera de la gramática");
  for (const key of json) if (!/^[A-Za-z0-9_]+$/.test(key)) throw refError("clave JSON fuera de la gramática");
  const segs = path.split(".");
  for (const rel of segs.slice(0, -1)) if (!TENANT_TABLE_SET.has(rel)) throw refError("relación fuera de las tablas de ONG");
}

/** `referencedTable` / `foreignTable` (`a` o `a.b`): cada tramo debe ser una tabla de ONG. */
function assertReferencedTable(opts: unknown): void {
  if (opts === null || typeof opts !== "object") return;
  for (const key of ["referencedTable", "foreignTable"]) {
    const v = (opts as Record<string, unknown>)[key];
    if (v === undefined) continue;
    if (typeof v !== "string" || !v.split(".").every((t) => TENANT_TABLE_SET.has(t))) throw refError(`${key} fuera de las tablas de ONG`);
  }
}

// Métodos cuyo primer argumento es una columna (filtros de postgrest-js 2.119 y order).
const COLUMN_FIRST = new Set([
  "eq", "neq", "gt", "gte", "lt", "lte", "like", "likeAllOf", "likeAnyOf", "ilike", "ilikeAllOf", "ilikeAnyOf",
  "regexMatch", "regexIMatch", "is", "isDistinct", "in", "notIn", "contains", "containedBy", "rangeGt", "rangeGte",
  "rangeLt", "rangeLte", "rangeAdjacent", "overlaps", "textSearch", "not", "filter", "order",
]);
// Dónde está el objeto de opciones (con referencedTable/foreignTable) en cada método que lo acepta.
const OPTIONS_ARG: Record<string, number> = { order: 1, limit: 1, range: 2, or: 1 };

/** Valida los argumentos de un método del builder antes de llamarlo. */
function assertBuilderArgs(method: string, args: unknown[]): void {
  if (method === "select") assertSelect(args[0]);
  if (COLUMN_FIRST.has(method)) assertColumnRef(args[0]);
  if (method === "match") {
    if (args[0] === null || typeof args[0] !== "object") throw refError("match sin objeto");
    for (const k of Object.keys(args[0] as object)) assertColumnRef(k);
  }
  const at = OPTIONS_ARG[method];
  if (at !== undefined) assertReferencedTable(args[at]);
}

// ── ONG activa ───────────────────────────────────────────────────────────────────────────────────────────

/** La ONG no está activa (suspendida, cancelada, inexistente) o no se pudo confirmar. Quien la recibe deniega. */
export class TenantInactiveError extends Error {
  constructor() {
    super("getTenantDb: la ONG no está activa");
    this.name = "TenantInactiveError";
  }
}

/** Cuánto vale un "activa" en caché (por proceso y por ONG). Un "no activa" o un error nunca se guarda. */
const ACTIVE_TTL_MS = 10_000;
type ActiveCache = Map<string, number>; // tenantId → vencimiento en ms
const activeCache: ActiveCache = new Map();

/** Olvida el "activa" en caché de esa ONG (cambio de estado: suspender/cancelar/reactivar). Solo este proceso. */
export function invalidateActiveCache(tenantId: string): void {
  activeCache.delete(tenantId);
}

/**
 * Antes de cada consulta: ¿la ONG está activa? Usa `tenant_is_active` (la misma función que usa la RLS vía
 * current_tenant_id), con el mismo cliente del plan. Así los dos planes rechazan igual a una ONG suspendida.
 * Falla cerrado: error de red, HTTP o respuesta distinta de `true` → TenantInactiveError.
 */
function activeCheck(client: SupabaseClient<Database, ClientOptions>, tenantId: string, cache: ActiveCache): () => Promise<void> {
  return async () => {
    const until = cache.get(tenantId);
    if (until !== undefined && until > Date.now()) return;
    let active = false;
    try {
      const { data, error } = await client.rpc("tenant_is_active", { p_tenant: tenantId });
      active = !error && data === true;
    } catch {
      active = false;
    }
    if (!active) {
      cache.delete(tenantId);
      throw new TenantInactiveError();
    }
    cache.set(tenantId, Date.now() + ACTIVE_TTL_MS);
  };
}

// ── Proxy del builder ────────────────────────────────────────────────────────────────────────────────────

// Lista blanca de métodos de filtro y transformación de postgrest-js 2.119 (PostgrestFilterBuilder,
// PostgrestTransformBuilder y `then` de PostgrestBuilder). Cualquier otro nombre da `undefined`: así no hay
// acceso a Object.prototype (con un getter metido así se obtenía el `this` real), ni a `setHeader`, ni a
// campos como `url` (sacar el filtro), `body` (cambiar la ONG ya validada) o `fetch` (el fetch del cliente,
// que en el plan B agrega la clave de servicio a cualquier URL).
const BUILDER_METHODS: ReadonlySet<string> = new Set([
  // filtros
  "eq", "neq", "gt", "gte", "lt", "lte", "like", "likeAllOf", "likeAnyOf", "ilike", "ilikeAllOf", "ilikeAnyOf",
  "regexMatch", "regexIMatch", "is", "isDistinct", "in", "notIn", "contains", "containedBy", "rangeGt", "rangeGte",
  "rangeLt", "rangeLte", "rangeAdjacent", "overlaps", "textSearch", "match", "not", "or", "filter",
  // transformaciones
  "select", "order", "limit", "range", "single", "maybeSingle", "csv", "geojson", "explain", "rollback",
  "returns", "overrideTypes", "abortSignal", "throwOnError", "maxAffected",
  // ejecución
  "then",
]);

type AnyBuilder = object & { then: unknown };
const isBuilder = (v: unknown): v is AnyBuilder =>
  v !== null && typeof v === "object" && typeof (v as AnyBuilder).then === "function" && "url" in v && "headers" in v;

/**
 * Busca el método en las clases de postgrest-js (la cadena de prototipos del builder, sin Object.prototype).
 * Solo valores función: nunca se ejecuta un getter, ni uno propio del objeto.
 */
function builderMethod(target: object, name: string): ((...a: unknown[]) => unknown) | undefined {
  for (let p = Object.getPrototypeOf(target); p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
    const d = Object.getOwnPropertyDescriptor(p, name);
    if (d) return typeof d.value === "function" ? (d.value as (...a: unknown[]) => unknown) : undefined;
  }
  return undefined;
}

/**
 * Envuelve un builder: solo deja llamar los métodos de BUILDER_METHODS (con `this` = builder real, pero sin
 * dejar salir ese `this`), valida los `select` y vuelve a envolver lo que devuelven. `then` primero confirma que
 * la ONG está activa. No deja leer campos, ni ver el prototipo, ni escribir/definir/borrar propiedades.
 */
function guard<B extends AnyBuilder>(target: B, beforeRun: () => Promise<void>): B {
  const deny = (): never => {
    throw new TypeError("getTenantDb: el builder es de solo lectura");
  };
  const proxy: B = new Proxy(target, {
    get(t, prop) {
      if (typeof prop !== "string" || !BUILDER_METHODS.has(prop)) return undefined;
      const fn = builderMethod(t, prop);
      if (!fn) return undefined;
      if (prop === "then") {
        return (onFulfilled?: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
          beforeRun()
            .then(() => new Promise((resolve, reject) => void fn.call(t, resolve, reject)))
            .then(onFulfilled, onRejected);
      }
      return (...args: unknown[]) => {
        assertBuilderArgs(prop, args);
        const r = fn.apply(t, args);
        if (r === t) return proxy;
        return isBuilder(r) ? guard(r, beforeRun) : r;
      };
    },
    has: (_t, prop) => typeof prop === "string" && BUILDER_METHODS.has(prop),
    set: deny,
    defineProperty: deny,
    deleteProperty: deny,
    setPrototypeOf: deny,
    preventExtensions: deny,
    getPrototypeOf: () => null,
    getOwnPropertyDescriptor: () => undefined,
    ownKeys: () => [],
  });
  return proxy;
}

/** Objeto congelado y sin prototipo (no hereda nada de Object.prototype). */
function frozenRecord<T extends object>(props: T): T {
  return Object.freeze(Object.assign(Object.create(null) as T, props));
}

/**
 * Arma el TenantDb sobre un cliente. En el plan B (`filter`) agrega el eq de la ONG a select/update/delete.
 * En los dos: valida filas y selects, y confirma que la ONG está activa antes de cada consulta.
 */
function scopedDb(client: SupabaseClient<Database, ClientOptions>, tenantId: string, mode: TenantDbMode, cache: ActiveCache): TenantDb {
  const filterReads = mode === "filter";
  const beforeRun = activeCheck(client, tenantId, cache);
  const scope = <B extends AnyBuilder>(b: B): B => {
    const scoped = filterReads ? (b as unknown as { eq(c: string, v: string): B }).eq("tenant_id", tenantId) : b;
    return guard(scoped, beforeRun);
  };
  const db: TenantDb = {
    tenantId,
    mode,
    from<T extends TenantTable>(table: T): FromResult<T> {
      if (!TENANT_TABLE_SET.has(table)) throw new Error("getTenantDb: tabla fuera de las tablas de ONG");
      // Se usa el builder sin tipos finos adentro; hacia afuera se devuelve con el tipo de supabase.from(table).
      const qb = client.from(table) as unknown as {
        select(...a: unknown[]): AnyBuilder;
        insert(v: unknown, o?: unknown): AnyBuilder;
        upsert(v: unknown, o?: unknown): AnyBuilder;
        update(v: unknown, o?: unknown): AnyBuilder;
        delete(o?: unknown): AnyBuilder;
      };
      const query = frozenRecord({
        select: (...args: unknown[]) => {
          assertSelect(args[0]);
          return scope(qb.select(...args));
        },
        insert: (values: unknown, opts?: unknown) => guard(qb.insert(scopeRows(values, tenantId), opts), beforeRun),
        upsert: (values: unknown, opts?: { onConflict?: string; ignoreDuplicates?: boolean }) => {
          assertSafeUpsert(table, opts);
          return guard(qb.upsert(scopeRows(values, tenantId), opts), beforeRun);
        },
        update: (values: unknown, opts?: unknown) => scope(qb.update(scopeRow(values, tenantId, false), opts)),
        delete: (opts?: unknown) => scope(qb.delete(opts)),
      });
      return query as unknown as FromResult<T>;
    },
  };
  return Object.freeze(db);
}

/**
 * Cliente de datos de la ONG `tenantId`. El plan sale de TENANT_DB_MODE (falla cerrado si falta o es inválido).
 * `tenantId` debe venir de getTenant()/getOngTenant() o de la sesión verificada.
 */
export function getTenantDb(tenantId: string): TenantDb {
  assertTenantId(tenantId);
  const mode = tenantDbMode();
  // El cliente crudo se crea acá y queda solo dentro del TenantDb: nunca se exporta.
  const client = mode === "jwt" ? jwtClient(tenantId) : createPlatformClient();
  return scopedDb(client, tenantId, mode, activeCache);
}

/**
 * SOLO para tests de instrumentación (src/lib/tenant/testing/instrumented.ts): plan B sobre un `fetch` dado,
 * con URL y clave falsas (no lee ninguna clave real). Permite verificar que toda consulta sale con el filtro.
 * Tiene su propia caché de "ONG activa" (no comparte la del proceso).
 */
export function filterTenantDbOverFetch(tenantId: string, fetchImpl: typeof fetch): TenantDb {
  assertTenantId(tenantId);
  const client = createClient<Database>("http://instrumented.invalid", "instrumented-sin-clave", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchImpl },
  });
  return scopedDb(client, tenantId, "filter", new Map());
}
