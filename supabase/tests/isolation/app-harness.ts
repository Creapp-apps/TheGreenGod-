// Arnés de IDOR de la app (spec §12.5, Task 10 de la Fase 3). Corre las Server Actions y los route handlers REALES
// contra el Supabase local con:
// - la sesión real de GoTrue de un usuario sembrado (cookies escritas por @supabase/ssr, igual que en el navegador);
// - los headers x-tenant-* firmados como los escribe el proxy (writeTenantHeaders) para el Host de la ONG.
// Lo único simulado es lo que no existe fuera de un request de Next: `next/headers` (headers()/cookies() leen el
// request armado acá) y `next/cache`. El archivo de test los registra así:
//   vi.mock("server-only", () => ({}));
//   vi.mock("next/headers", async () => (await import("./app-harness")).nextHeadersMock);
//   vi.mock("next/cache", async () => (await import("./app-harness")).nextCacheMock);
//   vi.mock("next/server", async (orig) => (await import("./app-harness")).nextServerMock(await orig()));
// Herramienta de test: no la importa código de la app.
import { createServerClient as createSsrClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { buildAlias } from "@/lib/identity/alias";
import { PLATFORM_TENANT_ID, PLATFORM_TENANT_NAME, PLATFORM_TENANT_SLUG } from "@/lib/tenant/constants";
import type { ResolvedTenant } from "@/lib/tenant/host-cache";
import { writeTenantHeaders } from "@/lib/tenant/signed-header";
import { getDb } from "./db";
import { ensurePlatformAdminUser, ROLE_KEYS, SEED_PASSWORD, seedEmail, TENANT_KEYS, TENANTS, type PlatformRoleKey, type RoleKey, type Seeded, type TenantKey } from "./fixtures";
import { localEnv } from "./rest";
import { totp } from "./totp";

/**
 * Cómo llega el request:
 * - `normal`: Host de la ONG del arnés, headers firmados por el proxy, cookies de la sesión.
 * - `spoof-client`: lo anterior + todo lo que un cliente puede inyectar apuntando a la otra ONG
 *   (X-Forwarded-Host, Forwarded, X-Original-Host, cookies tenant_id/x-tenant-id). Debe comportarse como `normal`.
 * - `copied-signature`: headers x-tenant-* firmados para la otra ONG (copiados de su host) en el Host de la del
 *   arnés → getTenant() lanza → denegado.
 * - `foreign-host`: request legítimo al Host de la otra ONG con la sesión de la del arnés → la ONG del JWT no es la
 *   del pedido → denegado (y la sesión local se cierra: se usa una sesión descartable).
 * - `platform-host`: request al host de plataforma (`_platform`) con la sesión de una ONG → denegado.
 * - `platform-admin-aal2`: request al host de plataforma con la sesión REAL de un superadmin (usuario `_platform` con fila
 *   en platform_admins, factor TOTP enrolado y verificado → aal2). El rol y las variantes (aal1, host de ONG) se eligen con
 *   `withPlatformAdmin`; sin eso, el rol es `owner`.
 * - `anonymous`: Host y headers firmados de la ONG del arnés pero SIN cookies (nadie inició sesión): el modo de las
 *   pantallas de login. La sesión que cree la action queda en un jar propio de ese request.
 */
export type RequestMode = "normal" | "spoof-client" | "copied-signature" | "foreign-host" | "platform-host" | "anonymous" | "platform-admin-aal2";
/** Modos en los que toda action con sesión tiene que denegar, sea cual sea el id. */
export const HOSTILE_MODES = ["copied-signature", "foreign-host", "platform-host"] as const satisfies readonly RequestMode[];

/** Lo que pasó al correr una action o un route handler. `redirect`/`not-found` son los throw de next/navigation. */
export type Outcome =
  | { kind: "value"; value: unknown }
  | { kind: "redirect"; location: string }
  | { kind: "not-found"; status: number }
  | { kind: "error"; name: string; message: string };

/** Datos de ONG que el cliente mete en el cuerpo para intentar elegir la ONG: toda action debe ignorarlos. */
export const spoofBody = (target: string, slug: string) => ({ tenant_id: target, tenantId: target, tenant: target, slug, "x-tenant-id": target });

const DENIED_PATHS = new Set(["/login", "/acceso-denegado", "/plataforma/login"]);
const DENIED_ERRORS = new Set(["TenantResolutionError", "TenantInactiveError"]);

/**
 * ¿El resultado es una denegación? `{ ok: false, error: "no_encontrado" }`, redirect a /login o /acceso-denegado,
 * notFound(), Response 401/403/404, o un error de resolución de ONG (getTenant/getTenantDb fallan cerrado).
 * Un `{ ok: true }`, un valor con datos o cualquier otro error NO cuentan como denegación.
 */
export function isDenied(o: Outcome): boolean {
  if (o.kind === "redirect") return DENIED_PATHS.has(o.location.split("?")[0]);
  if (o.kind === "not-found") return true;
  if (o.kind === "error") return DENIED_ERRORS.has(o.name);
  const v = o.value;
  if (v instanceof Response) return [401, 403, 404].includes(v.status);
  return !!v && typeof v === "object" && (v as { ok?: unknown }).ok === false && (v as { error?: unknown }).error === "no_encontrado";
}

/** expectDenied estricto para actions que devuelven `{ ok, error }`: exactamente `no_encontrado`. */
export function expectNoEncontrado(o: Outcome): void {
  if (o.kind !== "value" || JSON.stringify(o.value) !== JSON.stringify({ ok: false, error: "no_encontrado" })) {
    throw new Error(`se esperaba { ok: false, error: "no_encontrado" } y llegó ${JSON.stringify(o)}`);
  }
}

/** expectDenied laxo: cualquier forma de denegación de isDenied. */
export function expectAnyDenial(o: Outcome): void {
  if (!isDenied(o)) throw new Error(`se esperaba una denegación y llegó ${JSON.stringify(o)}`);
}

// ---------------------------------------------------------------------------------------------------------------
// Request simulado: lo leen los mocks de next/headers.

type Jar = Map<string, string>;
type RequestCtx = { headers: Headers; jar: Jar };

let current: RequestCtx | null = null;
/** Llamadas a next/cache durante el test (revalidatePath, revalidateTag, updateTag, refresh). */
export const cacheCalls: { fn: string; args: unknown[] }[] = [];

function requireCtx(): RequestCtx {
  if (!current) throw new Error("app-harness: headers()/cookies() fuera de un request (¿falta createHarness?)");
  return current;
}

type CookieArg = string | { name: string; value?: string };

function cookieStore(jar: Jar) {
  const entry = (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined);
  return {
    get: (n: CookieArg) => entry(typeof n === "string" ? n : n.name),
    getAll: (n?: CookieArg) => {
      const all = [...jar.entries()].map(([name, value]) => ({ name, value }));
      return n === undefined ? all : all.filter((c) => c.name === (typeof n === "string" ? n : n.name));
    },
    has: (n: string) => jar.has(n),
    set: (a: CookieArg, value?: string, opts?: { maxAge?: number; expires?: Date }) => {
      const name = typeof a === "string" ? a : a.name;
      const v = typeof a === "string" ? (value ?? "") : (a.value ?? "");
      const expired = (opts?.maxAge !== undefined && opts.maxAge <= 0) || (opts?.expires && opts.expires.getTime() <= Date.now());
      if (expired || v === "") jar.delete(name);
      else jar.set(name, v);
    },
    delete: (n: CookieArg) => void jar.delete(typeof n === "string" ? n : n.name),
    get size() {
      return jar.size;
    },
    toString: () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; "),
  };
}

/** Reemplazo de `next/headers`: headers() y cookies() del request armado por el arnés. */
export const nextHeadersMock = {
  headers: async () => new Headers(requireCtx().headers),
  cookies: async () => cookieStore(requireCtx().jar),
  draftMode: async () => ({ isEnabled: false, enable: () => {}, disable: () => {} }),
};

/**
 * `after()` de `next/server` fuera de un request de Next lanza. Este reemplazo corre la tarea enseguida y la guarda:
 * el caso la espera con drainAfter(). Uso: vi.mock("next/server", async (orig) => (await import("./app-harness")).nextServerMock(await orig())).
 */
const afterTasks: Promise<unknown>[] = [];
export function nextServerMock<T extends object>(orig: T): T & { after: (task: unknown) => void } {
  return {
    ...orig,
    after: (task: unknown) => {
      afterTasks.push(Promise.resolve().then(() => (typeof task === "function" ? (task as () => unknown)() : task)));
    },
  };
}
/** Espera las tareas de after() pendientes. */
export async function drainAfter(): Promise<void> {
  while (afterTasks.length) await afterTasks.shift();
}

/** Reemplazo de `next/cache`: registra las invalidaciones y deja pasar unstable_cache sin cachear. */
export const nextCacheMock = {
  revalidatePath: (...args: unknown[]) => void cacheCalls.push({ fn: "revalidatePath", args }),
  revalidateTag: (...args: unknown[]) => void cacheCalls.push({ fn: "revalidateTag", args }),
  updateTag: (...args: unknown[]) => void cacheCalls.push({ fn: "updateTag", args }),
  refresh: (...args: unknown[]) => void cacheCalls.push({ fn: "refresh", args }),
  unstable_cache: <F extends (...a: never[]) => unknown>(fn: F) => fn,
  unstable_noStore: () => {},
  cacheLife: () => {},
  cacheTag: () => {},
};

// ---------------------------------------------------------------------------------------------------------------

export interface Harness {
  seeded: Seeded;
  tenant: TenantKey;
  role: RoleKey;
  /** ONG del arnés y usuario de la sesión. */
  tenantId: string;
  userId: string;
  /** La otra ONG activa (B si el arnés es de A): la de los modos `copied-signature` y `foreign-host`. */
  foreign: TenantKey;
  /** Usuario de Auth del tenant técnico `_platform` (sin perfil de ONG): id de víctima para casos by-id. */
  platformUserId: string;
  /** Conexión `postgres` a la base local (bypassa RLS): para sembrar y verificar. */
  db: Client;
  tenantIdOf(k: TenantKey): string;
  /** Host de una ONG (`<slug>.<MIONG_ROOT_DOMAIN>`). */
  hostOf(k: TenantKey): string;
  /** Corre `fn` con el request en el modo dado (por defecto todo corre en `normal`). */
  withRequest<T>(mode: RequestMode, fn: () => Promise<T>): Promise<T>;
  /** Superadmin real del rol dado (se crea y enrola TOTP la primera vez). */
  platformAdmin(role: PlatformRoleKey): Promise<{ id: string; email: string }>;
  /**
   * Corre `fn` como el superadmin del rol dado (modo `platform-admin-aal2`). `aal: 1` presenta una sesión sin MFA;
   * `host: "ong"` presenta la sesión aal2 en el host de la ONG del arnés.
   */
  withPlatformAdmin<T>(role: PlatformRoleKey, opts: { aal?: 1 | 2; host?: "platform" | "ong" } | undefined, fn: () => Promise<T>): Promise<T>;
  /** Corre una action y captura redirect/notFound/errores como Outcome (nunca lanza). */
  invoke(fn: () => Promise<unknown>): Promise<Outcome>;
  /**
   * Llama a un route handler con un Request armado para el modo actual (Host, headers firmados y cookie de sesión).
   * `params` se pasa como Promise (Next 16). El Response queda en `{ kind: "value", value: Response }`.
   */
  callRoute(
    handler: (req: Request, ctx: { params: Promise<Record<string, string | string[]>> }) => unknown,
    opts?: { method?: string; path?: string; params?: Record<string, string | string[]>; body?: unknown; headers?: Record<string, string> },
  ): Promise<Outcome>;
  /** Huella de todo lo de una ONG: tablas con tenant_id, su fila de tenants, sus usuarios/sesiones de Auth y su prefijo de storage. */
  fingerprint(k: TenantKey | "_platform"): Promise<string>;
  /** Huellas de todas las ONG que no son la del arnés y de `_platform`. */
  foreignFingerprint(): Promise<Record<string, string>>;
  close(): Promise<void>;
}

const ENV_KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_JWT_SECRET",
  "TENANT_DB_MODE",
  "TENANT_HEADER_SECRET",
  "MIONG_ROOT_DOMAIN",
  "PLATFORM_HOST",
  "SITE_URL",
  "RESEND_API_KEY",
] as const;

const ROOT_DOMAIN = "localhost";
const PLATFORM_HOST = "plataforma.localhost";
const HEADER_SECRET = "idor-harness-secret-de-al-menos-32-bytes!!";
const PLATFORM_EMAIL = "iso-platform-idor@isolation.invalid";

/** Inicia sesión con @supabase/ssr sobre un jar en memoria: las cookies quedan como las deja el navegador. */
async function loginJar(email: string): Promise<Jar> {
  return (await loginSession(email)).jar;
}

async function loginSession(email: string) {
  const env = localEnv();
  const jar: Jar = new Map();
  const store = cookieStore(jar);
  const client = createSsrClient(env.API_URL, env.ANON_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => list.forEach(({ name, value, options }) => store.set(name, value, options)),
    },
  });
  const { error } = await client.auth.signInWithPassword({ email, password: SEED_PASSWORD });
  if (error) throw new Error(`app-harness: signIn ${email}: ${error.message}`);
  // el adaptador de @supabase/ssr escribe las cookies después del evento SIGNED_IN
  for (let i = 0; i < 20 && jar.size === 0; i++) await new Promise((r) => setTimeout(r, 10));
  if (jar.size === 0) throw new Error("app-harness: @supabase/ssr no escribió las cookies de sesión");
  return { jar, client };
}

/** Superadmin real: sesión en aal2 (TOTP enrolado y verificado) y una sesión nueva en aal1 a pedido. */
type PlatformSession = { id: string; email: string; aal2: Jar };

async function enrollAal2(email: string): Promise<Jar> {
  const { jar, client } = await loginSession(email);
  const en = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "iso-platform-harness" });
  if (en.error || !en.data) throw new Error(`app-harness: enroll ${email}: ${en.error?.message}`);
  const ver = await client.auth.mfa.challengeAndVerify({ factorId: en.data.id, code: totp(en.data.totp.secret) });
  if (ver.error) throw new Error(`app-harness: verify ${email}: ${ver.error.message}`);
  await new Promise((r) => setTimeout(r, 100)); // el adaptador escribe las cookies después del evento MFA_CHALLENGE_VERIFIED
  return jar;
}

function signedHeaders(t: ResolvedTenant, realHost: string): Headers {
  const h = new Headers({ host: realHost });
  writeTenantHeaders(h, t, HEADER_SECRET);
  // writeTenantHeaders firma para t.host; si el Host real es otro, la firma no cierra (copied-signature).
  return h;
}

export async function createHarness(s: Seeded, as: { tenant: TenantKey; role: RoleKey }): Promise<Harness> {
  const env = localEnv();
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.ANON_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
  process.env.SUPABASE_JWT_SECRET = env.JWT_SECRET;
  // plan A por defecto en local; TENANT_DB_MODE=filter en el entorno corre la misma suite contra el plan B
  process.env.TENANT_DB_MODE = saved.TENANT_DB_MODE === "filter" ? "filter" : "jwt";
  process.env.TENANT_HEADER_SECRET = HEADER_SECRET;
  process.env.MIONG_ROOT_DOMAIN = ROOT_DOMAIN;
  process.env.PLATFORM_HOST = PLATFORM_HOST;
  process.env.SITE_URL = "http://localhost:3000";
  delete process.env.RESEND_API_KEY; // mailer de consola: nunca sale un mail real

  const db = await getDb();
  const tenantIdOf = (k: TenantKey) => TENANTS[k].id;
  const hostOf = (k: TenantKey) => `${TENANTS[k].slug}.${ROOT_DOMAIN}`;
  const resolved = (k: TenantKey): ResolvedTenant => ({ id: tenantIdOf(k), slug: TENANTS[k].slug, name: `ONG ${k}`, host: hostOf(k) });
  const platform: ResolvedTenant = { id: PLATFORM_TENANT_ID, slug: PLATFORM_TENANT_SLUG, name: PLATFORM_TENANT_NAME, host: PLATFORM_HOST };
  const foreign: TenantKey = as.tenant === "B" ? "A" : "B";
  const email = seedEmail(as.tenant, as.role);

  // fila de tenant_users para cada usuario sembrado (el catálogo solo trae la del presidente): las actions de
  // identidad las buscan, y sin ellas un `no_encontrado` podría ser trivial
  for (const k of TENANT_KEYS) {
    for (const r of ROLE_KEYS) {
      const id = s.users[`${k}:${r}`].id;
      await db.query(
        `insert into public.tenant_users (auth_user_id, tenant_id, login_email, alias_email) values ($1, $2, $3, $4)
         on conflict (auth_user_id) do nothing`,
        [id, tenantIdOf(k), seedEmail(k, r), buildAlias(tenantIdOf(k), id)],
      );
    }
  }

  // usuario de `_platform` (cleanupTenants lo borra: sigue el patrón iso-%@isolation.invalid)
  const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  let platformUserId = (await db.query("select id from auth.users where email = $1", [PLATFORM_EMAIL])).rows[0]?.id as string | undefined;
  if (!platformUserId) {
    const { data, error } = await admin.auth.admin.createUser({
      email: PLATFORM_EMAIL,
      password: SEED_PASSWORD,
      email_confirm: true,
      app_metadata: { tenant_id: PLATFORM_TENANT_ID },
    });
    if (error || !data.user) throw new Error(`app-harness: createUser ${PLATFORM_EMAIL}: ${error?.message}`);
    platformUserId = data.user.id;
  }

  const mainJar = await loginJar(email);
  const tenantCols = (
    await db.query<{ table_name: string }>(
      `select c.table_name from information_schema.columns c join information_schema.tables t
         on t.table_schema = c.table_schema and t.table_name = c.table_name
        where c.table_schema = 'public' and c.column_name = 'tenant_id' and t.table_type = 'BASE TABLE' order by 1`,
    )
  ).rows
    .map((r) => r.table_name)
    // platform_alerts es telemetría de plataforma: un request hostil (firma o identificador ajeno, sesión de otra ONG) levanta
    // a propósito una alerta de la ONG dueña de la clave; no es un dato de negocio que el request haya alterado.
    .filter((t) => t !== "platform_alerts");

  const normalCtx = (): RequestCtx => ({ headers: signedHeaders(resolved(as.tenant), hostOf(as.tenant)), jar: mainJar });

  async function buildCtx(mode: RequestMode): Promise<RequestCtx> {
    const own = resolved(as.tenant);
    const other = resolved(foreign);
    switch (mode) {
      case "normal":
        return normalCtx();
      case "spoof-client": {
        const headers = signedHeaders(own, own.host);
        headers.set("x-forwarded-host", other.host);
        headers.set("forwarded", `host=${other.host};proto=https`);
        headers.set("x-original-host", other.host);
        const jar = new Map(mainJar);
        jar.set("tenant_id", other.id);
        jar.set("x-tenant-id", other.id);
        jar.set("x-tenant-slug", other.slug);
        return { headers, jar };
      }
      case "copied-signature":
        // firma válida de la otra ONG, pero el Host real es el propio: readSignedTenant la rechaza
        return { headers: signedHeaders(other, own.host), jar: new Map(mainJar) };
      case "foreign-host":
        return { headers: signedHeaders(other, other.host), jar: await loginJar(email) };
      case "platform-host":
        return { headers: signedHeaders(platform, platform.host), jar: await loginJar(email) };
      case "anonymous":
        return { headers: signedHeaders(own, own.host), jar: new Map() };
      case "platform-admin-aal2": {
        const a = await platformSession(adminSel.role);
        const jar = adminSel.aal === 1 ? await loginJar(a.email) : a.aal2;
        return { headers: adminSel.host === "ong" ? signedHeaders(own, own.host) : signedHeaders(platform, platform.host), jar };
      }
    }
  }

  const platformSessions = new Map<PlatformRoleKey, PlatformSession>();
  let adminSel: { role: PlatformRoleKey; aal: 1 | 2; host: "platform" | "ong" } = { role: "owner", aal: 2, host: "platform" };
  async function platformSession(role: PlatformRoleKey): Promise<PlatformSession> {
    const have = platformSessions.get(role);
    if (have) return have;
    const u = await ensurePlatformAdminUser(db, role);
    // un usuario reutilizado ya tiene factor: se borra y se enrola de nuevo (el secreto del anterior no se conserva)
    if (!u.fresh) await db.query("delete from auth.mfa_factors where user_id = $1", [u.id]);
    const made = { id: u.id, email: u.email, aal2: await enrollAal2(u.email) };
    platformSessions.set(role, made);
    return made;
  }

  current = normalCtx();

  async function invoke(fn: () => Promise<unknown>): Promise<Outcome> {
    try {
      return { kind: "value", value: await fn() };
    } catch (e) {
      const digest = (e as { digest?: unknown })?.digest;
      if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT;")) {
        return { kind: "redirect", location: digest.split(";").slice(2, -2).join(";") };
      }
      if (typeof digest === "string" && digest.startsWith("NEXT_HTTP_ERROR_FALLBACK;")) {
        return { kind: "not-found", status: Number(digest.split(";")[1]) };
      }
      const err = e instanceof Error ? e : new Error(String(e));
      return { kind: "error", name: err.name, message: err.message };
    }
  }

  async function fingerprint(k: TenantKey | "_platform"): Promise<string> {
    const id = k === "_platform" ? PLATFORM_TENANT_ID : tenantIdOf(k);
    const parts: string[] = [];
    const q = async (label: string, sql: string) => {
      const { rows } = await db.query(
        `select count(*)::int n, md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by to_jsonb(x)::text), '')) h from (${sql}) x`,
        [id],
      );
      parts.push(`${label}:${rows[0].n}:${rows[0].h}`);
    };
    for (const t of tenantCols) await q(t, `select * from public."${t}" where tenant_id = $1`);
    await q("tenants", "select * from public.tenants where id = $1");
    const authUsers = "select id from auth.users where raw_app_meta_data ->> 'tenant_id' = $1::text";
    await q(
      "auth.users",
      `select id, email, encrypted_password, banned_until, deleted_at, raw_app_meta_data, raw_user_meta_data, email_confirmed_at, updated_at
         from auth.users where id in (${authUsers})`,
    );
    await q("auth.identities", `select id, user_id, identity_data from auth.identities where user_id in (${authUsers})`);
    await q("auth.mfa_factors", `select id, user_id, status, factor_type from auth.mfa_factors where user_id in (${authUsers})`);
    // sesiones: una action que cierre la sesión de un usuario de otra ONG también es un efecto lateral
    await q("auth.sessions", `select id, user_id from auth.sessions where user_id in (${authUsers})`);
    await q("storage.objects", "select bucket_id, name, metadata from storage.objects where name like $1::text || '/%'");
    return parts.join(";");
  }

  const others = [...TENANT_KEYS.filter((k) => k !== as.tenant), "_platform" as const];

  const h: Harness = {
    seeded: s,
    tenant: as.tenant,
    role: as.role,
    tenantId: tenantIdOf(as.tenant),
    userId: s.users[`${as.tenant}:${as.role}`].id,
    foreign,
    platformUserId,
    db,
    tenantIdOf,
    hostOf,
    async withRequest(mode, fn) {
      const prev = current;
      current = await buildCtx(mode);
      try {
        return await fn();
      } finally {
        current = prev;
      }
    },
    invoke,
    async platformAdmin(role) {
      const a = await platformSession(role);
      return { id: a.id, email: a.email };
    },
    async withPlatformAdmin(role, opts, fn) {
      const prevSel = adminSel;
      adminSel = { role, aal: opts?.aal ?? 2, host: opts?.host ?? "platform" };
      try {
        return await this.withRequest("platform-admin-aal2", fn);
      } finally {
        adminSel = prevSel;
      }
    },
    async callRoute(handler, opts = {}) {
      const ctx = requireCtx();
      const headers = new Headers(ctx.headers);
      for (const [k, v] of Object.entries(opts.headers ?? {})) headers.set(k, v);
      if (ctx.jar.size) headers.set("cookie", cookieStore(ctx.jar).toString());
      const method = opts.method ?? "GET";
      const body = opts.body === undefined ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
      const { NextRequest } = await import("next/server");
      const req = new NextRequest(`http://${headers.get("host")}${opts.path ?? "/"}`, { method, headers, body });
      return invoke(async () => handler(req, { params: Promise.resolve(opts.params ?? {}) }));
    },
    fingerprint,
    async foreignFingerprint() {
      const out: Record<string, string> = {};
      for (const k of others) out[k] = await fingerprint(k);
      return out;
    },
    async close() {
      current = null;
      await db.end();
      for (const k of ENV_KEYS) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    },
  };
  return h;
}
