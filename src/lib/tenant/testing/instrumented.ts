import { filterTenantDbOverFetch, type TenantDb } from "../db";

/**
 * Instrumentación del plan B (§12.5): un TenantDb en modo `filter` sobre un `fetch` que graba cada request y
 * responde `[]`. Con `assertAllScoped` se verifica que ninguna consulta salga sin el filtro de la ONG.
 * No crea clientes por su cuenta ni lee claves: usa la fábrica de db.ts.
 */
export type RecordedRequest = { method: string; url: string; body: unknown };

/**
 * Estado simulado de la ONG para la consulta interna `rpc/tenant_is_active` que getTenantDb hace antes de cada
 * consulta: `active` es la respuesta, `fail` simula un error HTTP o de red, y `checks` cuenta cuántas veces se
 * preguntó. Esa consulta no se graba en `requests` (no es una consulta de datos de la ONG).
 */
export type TenantState = { active: boolean; fail?: "http" | "network"; checks?: number };

export function instrumentedTenantDb(
  tenantId: string,
  state: TenantState = { active: true },
): { db: TenantDb; requests: RecordedRequest[] } {
  const requests: RecordedRequest[] = [];
  const recordingFetch: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (new URL(url).pathname.endsWith("/rest/v1/rpc/tenant_is_active")) {
      state.checks = (state.checks ?? 0) + 1;
      if (state.fail === "network") throw new Error("sin red (simulado)");
      if (state.fail === "http") return new Response("boom", { status: 500 });
      return new Response(JSON.stringify(state.active), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const raw = init?.body;
    const body: unknown = typeof raw === "string" && raw !== "" ? JSON.parse(raw) : undefined;
    requests.push({ method, url, body });
    return new Response(method === "HEAD" ? null : "[]", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  return { db: filterTenantDbOverFetch(tenantId, recordingFetch), requests };
}

/**
 * Falla si algún request a `/rest/v1/` no está acotado a la ONG:
 * - GET/HEAD/PATCH/DELETE: la URL debe llevar `tenant_id=eq.<id>` (y un PATCH no puede traer otra ONG en el cuerpo);
 * - POST: cada fila del cuerpo debe traer `tenant_id` = <id>. Un POST a `/rest/v1/rpc/` siempre falla (no hay RPC).
 * Sin requests también falla: un test que no emitió nada no prueba nada.
 */
export function assertAllScoped(requests: readonly RecordedRequest[], tenantId: string): void {
  if (requests.length === 0) throw new Error("assertAllScoped: no hubo requests");
  for (const r of requests) {
    const url = new URL(r.url);
    if (!url.pathname.includes("/rest/v1/")) continue;
    const where = `${r.method} ${url.pathname}${url.search}`;
    if (url.pathname.includes("/rest/v1/rpc/")) throw new Error(`assertAllScoped: RPC no permitida: ${where}`);
    if (["GET", "HEAD", "PATCH", "DELETE"].includes(r.method)) {
      if (!url.searchParams.getAll("tenant_id").includes(`eq.${tenantId}`)) throw new Error(`assertAllScoped: sin filtro de ONG: ${where}`);
      if (r.method === "PATCH") {
        const b = r.body as Record<string, unknown> | undefined;
        if (b && typeof b === "object" && "tenant_id" in b && b.tenant_id !== tenantId) throw new Error(`assertAllScoped: PATCH con otra ONG: ${where}`);
      }
    } else if (r.method === "POST") {
      const rows = Array.isArray(r.body) ? r.body : [r.body];
      for (const row of rows) {
        if (!row || typeof row !== "object" || (row as Record<string, unknown>).tenant_id !== tenantId) {
          throw new Error(`assertAllScoped: fila sin la ONG: ${where}`);
        }
      }
    } else {
      throw new Error(`assertAllScoped: método inesperado: ${where}`);
    }
  }
}
