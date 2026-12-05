import { createHash } from "node:crypto";
import http from "node:http";
import { createServerClient } from "@supabase/ssr";
import { getDb } from "../../supabase/tests/isolation/db";
import { ensurePlatformAdminUser, SEED_PASSWORD, type PlatformRoleKey } from "../../supabase/tests/isolation/fixtures";
import { totp } from "../../supabase/tests/isolation/totp";
import { SESSION_COOKIE_OPTIONS } from "../../src/lib/supabase/cookie-options";

export const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3219";
export const MODE = process.env.E2E_DB_MODE ?? "?";

export type Res = { status: number; headers: Record<string, string>; raw: string[]; setCookies: string[]; body: string };

type ReqOpts = {
  host?: string | string[]; // Host (varios = cabecera duplicada)
  method?: string;
  headers?: Record<string, string>;
  cookie?: string;
  body?: string;
};

/** Pedido HTTP real al servidor de prueba con el Host que se quiera (Node http: permite Host arbitrario y duplicado). */
export function req(path: string, o: ReqOpts = {}): Promise<Res> {
  const url = new URL(BASE);
  const flat: string[] = [];
  for (const h of Array.isArray(o.host) ? o.host : o.host ? [o.host] : []) flat.push("Host", h);
  for (const [k, v] of Object.entries(o.headers ?? {})) flat.push(k, v);
  if (o.cookie) flat.push("Cookie", o.cookie);
  if (o.body !== undefined) flat.push("Content-Length", String(Buffer.byteLength(o.body)));
  return new Promise((resolve, reject) => {
    const r = http.request(
      { host: url.hostname, port: url.port, path, method: o.method ?? "GET", headers: flat as unknown as http.OutgoingHttpHeaders, setHost: false, agent: false },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) headers[k] = Array.isArray(v) ? v.join(", ") : String(v);
          resolve({ status: res.statusCode ?? 0, headers, raw: res.rawHeaders, setCookies: res.headers["set-cookie"] ?? [], body: Buffer.concat(chunks).toString("utf8") });
        });
      },
    );
    r.on("error", reject);
    r.setTimeout(30000, () => r.destroy(new Error(`timeout ${path}`)));
    if (o.body !== undefined) r.write(o.body);
    r.end();
  });
}

export const get = (host: string, path: string, extra: Omit<ReqOpts, "host"> = {}) => req(path, { host, ...extra });

/** Los valores de una cabecera (puede repetirse) en minúsculas, juntos para buscar con regex. */
export const hdr = (r: Res, name: string) => r.headers[name.toLowerCase()] ?? "";
export const varyHost = (r: Res) => /(^|,)\s*host\s*(,|$)/i.test(hdr(r, "vary"));
export const noStore = (r: Res) => /private/i.test(hdr(r, "cache-control")) && /no-store/i.test(hdr(r, "cache-control"));
/** Una Set-Cookie que borra la cookie (Max-Age=0 o Expires en el pasado). */
export const clearsCookie = (c: string) => /max-age=0/i.test(c) || /expires=\w{3}, \d\d \w{3} (1970|19[0-9]{2})/i.test(c);

/** Cookie de sesión REAL: login con GoTrue vía @supabase/ssr y las mismas opciones de cookie que usa la app. */
export async function loginCookies(email: string): Promise<{ header: string; cookies: { name: string; value: string; options: Record<string, unknown> }[] }> {
  const jar = new Map<string, { value: string; options: Record<string, unknown> }>();
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll: () => [...jar].map(([name, c]) => ({ name, value: c.value })),
      setAll: (list) => list.forEach(({ name, value, options }) => jar.set(name, { value, options: options as Record<string, unknown> })),
    },
  });
  const { error } = await sb.auth.signInWithPassword({ email, password: SEED_PASSWORD });
  if (error) throw new Error(`login ${email}: ${error.message}`);
  await new Promise((r) => setTimeout(r, 100)); // setAll corre en un callback asíncrono
  const cookies = [...jar].filter(([, c]) => c.value).map(([name, c]) => ({ name, value: c.value, options: c.options }));
  if (cookies.length === 0) throw new Error("login sin cookies");
  return { header: cookies.map((c) => `${c.name}=${c.value}`).join("; "), cookies };
}

/** Reescribe la sesión de las cookies con `expires_at` vencido (fuerza al proxy a refrescar el token). */
export function expiredSessionCookie(cookies: { name: string; value: string }[]): string {
  const base = cookies[0].name.replace(/\.\d+$/, "");
  const joined = cookies.filter((c) => c.name === base || c.name.startsWith(`${base}.`)).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true })).map((c) => c.value).join("");
  if (!joined.startsWith("base64-")) throw new Error("formato de cookie inesperado");
  const session = JSON.parse(Buffer.from(joined.slice(7), "base64url").toString("utf8"));
  session.expires_at = 1;
  return `${base}=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
}

/** Huella de lo que escribiría un efecto: filas por tabla (md5 del contenido) en toda la base, para detectar efectos. */
export async function dbFingerprint(tables: string[]): Promise<Record<string, string>> {
  const db = await getDb();
  try {
    const out: Record<string, string> = {};
    for (const t of tables) {
      const { rows } = await db.query(`select count(*)::int as n, coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h from public.${t} x`);
      out[t] = `${rows[0].n}:${rows[0].h}`;
    }
    return out;
  } finally {
    await db.end();
  }
}

export const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);

/** Cookie de un superadmin REAL en aal2: usuario `_platform` con fila en platform_admins, TOTP enrolado y verificado contra GoTrue. */
export async function platformAdminCookie(role: PlatformRoleKey = "owner"): Promise<string> {
  const db = await getDb();
  let email: string;
  try {
    const u = await ensurePlatformAdminUser(db, role);
    if (!u.fresh) await db.query("delete from auth.mfa_factors where user_id = $1", [u.id]);
    email = u.email;
  } finally {
    await db.end();
  }
  const jar = new Map<string, string>();
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => list.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const login = await sb.auth.signInWithPassword({ email, password: SEED_PASSWORD });
  if (login.error) throw new Error(`login ${email}: ${login.error.message}`);
  const en = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "e2e-platform" });
  if (en.error || !en.data) throw new Error(`enroll: ${en.error?.message}`);
  const ver = await sb.auth.mfa.challengeAndVerify({ factorId: en.data.id, code: totp(en.data.totp.secret) });
  if (ver.error) throw new Error(`verify: ${ver.error.message}`);
  await new Promise((r) => setTimeout(r, 150)); // setAll corre en un callback asíncrono
  return [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
}

const unescapeHtml = (v: string) => v.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name.replace(/[$]/g, "\\$")}="([^"]*)"`).exec(tag);
  return m ? unescapeHtml(m[1]) : null;
};

/** Los <form> del HTML con sus campos (name → value) de los <input> y <textarea>. Incluye los ocultos `$ACTION_*` de los Server Actions. */
export function htmlForms(html: string): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (const f of html.matchAll(/<form\b[\s\S]*?<\/form>/g)) {
    const fields: Record<string, string> = {};
    for (const t of f[0].matchAll(/<(?:input|textarea|select)\b[^>]*>/g)) {
      const name = attr(t[0], "name");
      if (name) fields[name] = attr(t[0], "value") ?? "";
    }
    out.push(fields);
  }
  return out;
}

/**
 * Manda un formulario como lo haría el navegador sin JavaScript (envío progresivo de un Server Action real): `base` son
 * los campos del formulario que salió en la página (con los `$ACTION_*`), `fields` los que se completan o pisan.
 */
export async function submitForm(host: string, path: string, base: Record<string, string>, fields: Record<string, string>, cookie: string): Promise<Res> {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ ...base, ...fields })) fd.append(k, v);
  const enc = new Response(fd);
  const type = enc.headers.get("content-type")!;
  const body = Buffer.from(await enc.arrayBuffer()).toString("utf8");
  return req(path, { host, method: "POST", cookie, body, headers: { "Content-Type": type, Origin: `http://${host}` } });
}
