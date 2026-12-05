import { execSync } from "node:child_process";
import { createHmac } from "node:crypto";

export type RestResult = { status: number; rows: unknown[]; error?: string };

export interface Rest {
  select(table: string, query?: string): Promise<RestResult>;
  insert(table: string, row: object): Promise<RestResult>;
  /**
   * Insert con `Prefer: return=minimal` (como supabase-js sin `.select()`): sin RETURNING, PostgREST no aplica la
   * política de SELECT a la fila nueva, así que solo el WITH CHECK de la RLS puede rechazarla.
   */
  insertMinimal(table: string, row: object): Promise<RestResult>;
  /** Igual que supabase-js `.upsert(row, { onConflict })`: sin `onConflict` PostgREST usa la clave primaria. */
  upsert(table: string, row: object, onConflict?: string): Promise<RestResult>;
  update(table: string, match: string, patch: object): Promise<RestResult>;
  remove(table: string, match: string): Promise<RestResult>;
  rpc(fn: string, args: object): Promise<RestResult>;
}

export type LocalEnv = Record<string, string>;
let cached: LocalEnv | null = null;

/** Credenciales del stack local: `pnpm exec supabase status -o env` (cacheado por proceso). */
export function localEnv(): LocalEnv {
  if (cached) return cached;
  const out = execSync("pnpm exec supabase status -o env 2>/dev/null", { encoding: "utf8" });
  cached = Object.fromEntries(
    out
      .split("\n")
      .map((l) => l.match(/^(\w+)="?(.*?)"?$/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => [m[1], m[2]]),
  );
  for (const k of ["REST_URL", "ANON_KEY", "SERVICE_ROLE_KEY", "JWT_SECRET", "DB_URL", "API_URL"]) {
    if (!cached[k]) throw new Error(`Falta ${k} en 'supabase status -o env' (¿está corriendo pnpm db:start?)`);
  }
  return cached;
}

function client(token: string | null, apikey: string): Rest {
  const { REST_URL } = localEnv();
  async function call(method: string, path: string, body?: object, prefer = "return=representation"): Promise<RestResult> {
    const headers: Record<string, string> = { apikey, "Content-Type": "application/json", Prefer: prefer };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${REST_URL}/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (res.ok) {
      const rows = Array.isArray(parsed) ? parsed : parsed === null ? [] : [parsed];
      return { status: res.status, rows };
    }
    const msg = parsed && typeof parsed === "object" && "message" in parsed ? String((parsed as { message: unknown }).message) : text;
    return { status: res.status, rows: [], error: msg };
  }
  const q = (query?: string) => (query ? `?${query}` : "");
  return {
    select: (table, query) => call("GET", `${table}${q(query)}`),
    insert: (table, row) => call("POST", table, row),
    insertMinimal: (table, row) => call("POST", table, row, "return=minimal"),
    upsert: (table, row, onConflict) =>
      call(
        "POST",
        onConflict ? `${table}?on_conflict=${encodeURIComponent(onConflict)}` : table,
        row,
        "return=representation,resolution=merge-duplicates",
      ),
    update: (table, match, patch) => call("PATCH", `${table}?${match}`, patch),
    remove: (table, match) => call("DELETE", `${table}?${match}`),
    rpc: (fn, args) => call("POST", `rpc/${fn}`, args),
  };
}

/** Cliente PostgREST real. `null` = solo apikey anónima. */
export function restAs(token: string | null): Rest {
  return client(token, localEnv().ANON_KEY);
}

/** Cliente con la service_role (bypassa RLS). */
export function serviceRest(): Rest {
  const { SERVICE_ROLE_KEY } = localEnv();
  return client(SERVICE_ROLE_KEY, SERVICE_ROLE_KEY);
}

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

/** JWT HS256 firmado con el secreto JWT legado del stack local (PostgREST lo acepta). Agrega iat/exp. */
export function signJwt(claims: Record<string, unknown>, ttlSec = 60): string {
  const iat = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ iat, exp: iat + ttlSec, ...claims });
  const sig = createHmac("sha256", localEnv().JWT_SECRET).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

/** JWT HS256 de vida corta con role=tenant_service y claim de primer nivel tenant_id. */
export function signTenantServiceJwt(tenantId: string | null, ttlSec = 60): string {
  const claims: Record<string, unknown> = { role: "tenant_service" };
  if (tenantId !== null) claims.tenant_id = tenantId;
  return signJwt(claims, ttlSec);
}
