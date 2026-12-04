import "server-only";
import { createHmac } from "node:crypto";
import { createClient, type PostgrestQueryBuilder, type SupabaseClient } from "@supabase/supabase-js";
import { createPlatformClient } from "@/lib/platform/db";
import type { Database } from "@/types/database.types";
import { PLATFORM_TENANT_ID } from "./constants";

/**
 * Cliente de datos de UNA ONG (§6.3, §20 Q-B). Dos implementaciones tras la misma interfaz:
 * - plan A (`jwt`): cliente con la clave anónima y un JWT HS256 de 30 s con `role = tenant_service` y claim
 *   `tenant_id`. PostgREST adopta el rol y la RLS de la base aísla (política `tenant_service_all`, migración 0029).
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
  appointments: true,
  asociacion_borradores: true,
  business_settings: true,
  case_events: true,
  consents: true,
  contacts: true,
  conversations: true,
  dispensations: true,
  doctor_availability: true,
  doctor_time_off: true,
  doctors: true,
  finance_accounts: true,
  finance_categories: true,
  finance_movements: true,
  lead_events: true,
  leads: true,
  member_payments: true,
  members: true,
  messages: true,
  org_documents: true,
  profiles: true,
  public_submissions: true,
  purchase_items: true,
  purchases: true,
  reprocann_cases: true,
  stock_movements: true,
  strains: true,
  suppliers: true,
  supplies: true,
};

/** Lista de las tablas de ONG permitidas (para tests y guardias). */
export const TENANT_TABLES: readonly TenantTable[] = Object.freeze(Object.keys(TENANT_TABLE_RECORD) as TenantTable[]);
const TENANT_TABLE_SET: ReadonlySet<string> = new Set(TENANT_TABLES);

/**
 * Tablas cuya clave primaria incluye tenant_id (relevado con pg_constraint). Un upsert sin `onConflict` usa la
 * clave primaria: en estas el conflicto nunca puede caer en una fila de otra ONG.
 */
const TENANT_PK_TABLES: ReadonlySet<string> = new Set(["business_settings"]);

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

/** JWT HS256 de 30 s con `role = tenant_service` y claim de primer nivel `tenant_id` (spike S1). */
export function signTenantServiceToken(tenantId: string, opts: { now?: () => number; secret?: string } = {}): string {
  assertTenantId(tenantId);
  const secret = jwtSecret(opts.secret);
  const iat = Math.floor((opts.now ?? Date.now)() / 1000);
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ iat, exp: iat + TENANT_TOKEN_TTL_SEC, role: "tenant_service", tenant_id: tenantId });
  const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

// Un token por ONG, en memoria del proceso. Se compara también el secreto: si rota, se firma de nuevo.
const tokenCache = new Map<string, { token: string; exp: number; secret: string }>();

function currentToken(tenantId: string, secret: string): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const hit = tokenCache.get(tenantId);
  if (hit && hit.secret === secret && hit.exp - nowSec > TENANT_TOKEN_RENEW_SEC) return hit.token;
  const token = signTenantServiceToken(tenantId, { secret });
  tokenCache.set(tenantId, { token, exp: nowSec + TENANT_TOKEN_TTL_SEC, secret });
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

// Campos internos del builder de postgrest-js: con ellos se podría sacar el filtro (url), cambiar el método,
// el cuerpo o los headers (en el plan B llevan la clave de servicio). No se exponen.
const HIDDEN = new Set(["url", "headers", "fetch", "body", "method", "schema", "setHeader", "signal", "cloneRequestState"]);

type AnyBuilder = object & { then: unknown };
const isBuilder = (v: unknown): v is AnyBuilder =>
  v !== null && typeof v === "object" && typeof (v as AnyBuilder).then === "function" && "url" in v && "headers" in v;

/**
 * Envuelve un builder de filtros/transformaciones: solo deja llamar métodos (eq, order, single, then, …) y
 * vuelve a envolver lo que devuelven. No deja leer campos ni escribir/definir/borrar propiedades.
 */
function guard<B extends AnyBuilder>(target: B): B {
  const deny = () => {
    throw new TypeError("getTenantDb: el builder es de solo lectura");
  };
  const proxy: B = new Proxy(target, {
    get(t, prop) {
      if (typeof prop === "string" && HIDDEN.has(prop)) return undefined;
      const v: unknown = Reflect.get(t, prop, t);
      if (typeof v !== "function") return undefined;
      return (...args: unknown[]) => {
        const r: unknown = v.apply(t, args);
        if (r === t) return proxy;
        return isBuilder(r) ? guard(r) : r;
      };
    },
    set: deny,
    defineProperty: deny,
    deleteProperty: deny,
    setPrototypeOf: deny,
    getOwnPropertyDescriptor: () => undefined,
    ownKeys: () => [],
  });
  return proxy;
}

/** Arma el TenantDb sobre un cliente. `filterReads`: plan B (agrega el eq de la ONG a select/update/delete). */
function scopedDb(client: SupabaseClient<Database, ClientOptions>, tenantId: string, mode: TenantDbMode): TenantDb {
  const filterReads = mode === "filter";
  const scope = <B extends AnyBuilder>(b: B): B => {
    const scoped = filterReads ? (b as unknown as { eq(c: string, v: string): B }).eq("tenant_id", tenantId) : b;
    return guard(scoped);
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
      const query = {
        select: (...args: unknown[]) => scope(qb.select(...args)),
        insert: (values: unknown, opts?: unknown) => guard(qb.insert(scopeRows(values, tenantId), opts)),
        upsert: (values: unknown, opts?: { onConflict?: string; ignoreDuplicates?: boolean }) => {
          assertSafeUpsert(table, opts);
          return guard(qb.upsert(scopeRows(values, tenantId), opts));
        },
        update: (values: unknown, opts?: unknown) => scope(qb.update(scopeRow(values, tenantId, false), opts)),
        delete: (opts?: unknown) => scope(qb.delete(opts)),
      };
      return Object.freeze(query) as unknown as FromResult<T>;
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
  return scopedDb(client, tenantId, mode);
}

/**
 * SOLO para tests de instrumentación (src/lib/tenant/testing/instrumented.ts): plan B sobre un `fetch` dado,
 * con URL y clave falsas (no lee ninguna clave real). Permite verificar que toda consulta sale con el filtro.
 */
export function filterTenantDbOverFetch(tenantId: string, fetchImpl: typeof fetch): TenantDb {
  assertTenantId(tenantId);
  const client = createClient<Database>("http://instrumented.invalid", "instrumented-sin-clave", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchImpl },
  });
  return scopedDb(client, tenantId, "filter");
}
