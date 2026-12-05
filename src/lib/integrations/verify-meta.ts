import "server-only";
import { GRAPH_BASE } from "@/lib/meta/send";

// Verifica contra Graph que los ids públicos de Meta que una ONG quiere guardar son de su propia cuenta, usando el
// token de ESA ONG (el de la sesión; nunca uno de plataforma ni de otra ONG). Evita que una ONG reclame ids de otra
// antes que su dueña. El token viaja solo en el header Authorization: no se loguea ni se devuelve, y de las
// respuestas de Graph no se guarda ni se loguea nada más que el id y el código de error.

export type MetaIdField = "phone_number_id" | "page_id" | "ig_user_id" | "waba_id";
export type MetaOwnership = { ok: true } | { ok: false; reason: "not_owner" | "invalid_token" | "unavailable"; field?: string };

const TIMEOUT_MS = 5_000;

type Outcome = { kind: "ok" } | { kind: "not_owner" } | { kind: "invalid_token" } | { kind: "unavailable" };

async function checkOne(graphToken: string, id: string): Promise<Outcome & { retry?: boolean }> {
  let res: Response;
  try {
    res = await fetch(`${GRAPH_BASE}/${encodeURIComponent(id)}?fields=id`, {
      headers: { Authorization: `Bearer ${graphToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable", retry: true };
  }
  if (res.status >= 500) return { kind: "unavailable", retry: true };
  let body: { id?: unknown; error?: { code?: unknown } } | null = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const code = body?.error?.code;
  if (res.status === 401 || code === 190 || code === 10) return { kind: "invalid_token" };
  if (res.status === 400 || res.status === 403 || res.status === 404) return { kind: "not_owner" };
  if (!res.ok) return { kind: "unavailable" };
  return body?.id === id ? { kind: "ok" } : { kind: "not_owner" };
}

/**
 * Por cada id presente (y distinto de `stored`, para no gastar llamadas en lo que no cambió) hace
 * GET {GRAPH_BASE}/{id}?fields=id con el token de la ONG; 5 s de timeout y un solo reintento ante red/5xx.
 */
export async function verifyMetaOwnership(input: {
  graphToken: string;
  identifiers: Partial<Record<MetaIdField, string>>;
  stored?: Partial<Record<MetaIdField, string>>;
}): Promise<MetaOwnership> {
  for (const [field, id] of Object.entries(input.identifiers) as [MetaIdField, string | undefined][]) {
    if (!id || id === input.stored?.[field]) continue;
    let out = await checkOne(input.graphToken, id);
    if (out.retry) out = await checkOne(input.graphToken, id);
    if (out.kind === "ok") continue;
    if (out.kind === "not_owner") return { ok: false, reason: "not_owner", field };
    return { ok: false, reason: out.kind };
  }
  return { ok: true };
}
