import "server-only";
import { GRAPH_BASE } from "@/lib/meta/send";

// Verifica contra Graph que los ids públicos de Meta que una ONG quiere guardar son de su propia cuenta, usando el
// token de ESA ONG (el de la sesión; nunca uno de plataforma ni de otra ONG). Un GET /{id} no alcanza: una Página
// pública responde 200 a cualquier token. Por eso cada tipo se prueba por su camino:
//   page_id         -> aparece en /me/accounts, o /me es esa Página (token de página)
//   ig_user_id      -> es el instagram_business_account de la Página (nueva o la ya verificada guardada)
//   waba_id         -> /{waba}/phone_numbers responde 200 con el token
//   phone_number_id -> está en /{waba}/phone_numbers (waba nueva o la ya verificada guardada)
// El token viaja solo en el header Authorization: no se loguea ni se devuelve, y de las respuestas de Graph no se
// guarda ni se loguea nada más que ids y códigos de error.

export type MetaIdField = "phone_number_id" | "page_id" | "ig_user_id" | "waba_id";
export type MetaOwnership =
  | { ok: true }
  | { ok: false; reason: "not_owner" | "invalid_token" | "unavailable"; field?: string }
  // falta el id padre (Página para IG, WABA para el número) y no se puede probar: no se deja pasar en silencio
  | { ok: false; reason: "missing_parent"; field: MetaIdField; parent: "page_id" | "waba_id" };

const TIMEOUT_MS = 5_000;
const MAX_PAGES = 5;
// Límites de uso de Graph: no dicen nada sobre la propiedad del id
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613]);

type Got = { kind: "ok"; body: any } | { kind: "denied" } | { kind: "invalid_token" } | { kind: "unavailable" }; // eslint-disable-line @typescript-eslint/no-explicit-any

async function once(token: string, path: string): Promise<Got & { retry?: boolean }> {
  let res: Response;
  try {
    res = await fetch(`${GRAPH_BASE}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable", retry: true };
  }
  if (res.status >= 500) return { kind: "unavailable", retry: true };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const code = body?.error?.code;
  if (typeof code === "number" && RATE_LIMIT_CODES.has(code)) return { kind: "unavailable" };
  if (res.status === 401 || code === 190 || code === 10) return { kind: "invalid_token" };
  if (res.status === 400 || res.status === 403 || res.status === 404) return { kind: "denied" };
  if (!res.ok) return { kind: "unavailable" };
  return { kind: "ok", body };
}

async function get(token: string, path: string): Promise<Got> {
  let out = await once(token, path);
  if (out.retry) out = await once(token, path);
  return out;
}

const ids = (body: { data?: unknown }): string[] =>
  Array.isArray(body?.data) ? body.data.map((x: { id?: unknown }) => x?.id).filter((x: unknown): x is string => typeof x === "string") : [];

/** ¿`target` está en la lista paginada de `path`? */
async function listed(token: string, path: string, target: string): Promise<{ found: boolean } | Exclude<Got, { kind: "ok" }>> {
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = `${path}${path.includes("?") ? "&" : "?"}fields=id&limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`;
    const got = await get(token, q);
    if (got.kind !== "ok") return got;
    if (ids(got.body).includes(target)) return { found: true };
    after = got.body?.paging?.next ? got.body?.paging?.cursors?.after : undefined;
    if (!after) break;
  }
  return { found: false };
}

type Step = "yes" | "no" | { fail: MetaOwnership };

const fail = (g: Exclude<Got, { kind: "ok" }>): Step =>
  g.kind === "denied" ? "no" : { fail: { ok: false, reason: g.kind } as MetaOwnership };

async function checkPage(token: string, page: string): Promise<Step> {
  const l = await listed(token, "/me/accounts", page);
  if ("found" in l) {
    if (l.found) return "yes";
  } else if (l.kind !== "denied") return fail(l); // token inválido o Graph caído; "denied" = token de página, se prueba /me
  const me = await get(token, "/me?fields=id");
  if (me.kind === "ok") return me.body?.id === page ? "yes" : "no";
  return fail(me);
}

async function checkIg(token: string, page: string, ig: string): Promise<Step> {
  const got = await get(token, `/${encodeURIComponent(page)}?fields=instagram_business_account`);
  if (got.kind === "ok") return got.body?.instagram_business_account?.id === ig ? "yes" : "no";
  return fail(got);
}

async function checkWaba(token: string, waba: string): Promise<Step> {
  const got = await get(token, `/${encodeURIComponent(waba)}/phone_numbers?fields=id&limit=1`);
  if (got.kind === "ok") return "yes";
  return fail(got);
}

async function checkPhone(token: string, waba: string, phone: string): Promise<Step> {
  const l = await listed(token, `/${encodeURIComponent(waba)}/phone_numbers`, phone);
  if ("found" in l) return l.found ? "yes" : "no";
  return fail(l);
}

/**
 * Verifica los ids presentes en `identifiers` que cambiaron respecto de `stored` (los ids guardados, ya sin los que
 * esta misma operación borra). `stored` también aporta la Página/WABA padre cuando no llega una nueva.
 * 5 s de timeout por llamada y un solo reintento ante red/5xx.
 */
export async function verifyMetaOwnership(input: {
  graphToken: string;
  identifiers: Partial<Record<MetaIdField, string>>;
  stored?: Partial<Record<MetaIdField, string>>;
}): Promise<MetaOwnership> {
  const { graphToken: t, identifiers, stored } = input;
  const todo = (f: MetaIdField) => {
    const v = identifiers[f];
    return v && v !== stored?.[f] ? v : undefined;
  };
  const run = (field: MetaIdField, s: Step): MetaOwnership | null =>
    s === "yes" ? null : s === "no" ? { ok: false, reason: "not_owner", field } : s.fail;

  const page = todo("page_id");
  if (page) {
    const r = run("page_id", await checkPage(t, page));
    if (r) return r;
  }
  const ig = todo("ig_user_id");
  if (ig) {
    const parent = identifiers.page_id || stored?.page_id;
    if (!parent) return { ok: false, reason: "missing_parent", field: "ig_user_id", parent: "page_id" };
    const r = run("ig_user_id", await checkIg(t, parent, ig));
    if (r) return r;
  }
  const waba = todo("waba_id");
  if (waba) {
    const r = run("waba_id", await checkWaba(t, waba));
    if (r) return r;
  }
  const phone = todo("phone_number_id");
  if (phone) {
    const parent = identifiers.waba_id || stored?.waba_id;
    if (!parent) return { ok: false, reason: "missing_parent", field: "phone_number_id", parent: "waba_id" };
    const r = run("phone_number_id", await checkPhone(t, parent, phone));
    if (r) return r;
  }
  return { ok: true };
}
