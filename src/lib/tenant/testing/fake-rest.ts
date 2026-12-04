import { filterTenantDbOverFetch, type TenantDb } from "../db";
import type { RecordedRequest } from "./instrumented";

/**
 * Como instrumentedTenantDb, pero con filas simuladas por tabla (para actions que leen antes de escribir).
 * `rows(table, method, url)` devuelve lo que el servidor "encontró"; `[]` por defecto. Graba cada request de datos.
 * `count` simula el total de un `select(..., { count: "exact", head: true })`.
 */
export function fakeRestTenantDb(
  tenantId: string,
  rows: (table: string, method: string, url: URL) => unknown[] = () => [],
  count = 0,
): { db: TenantDb; requests: RecordedRequest[] } {
  const requests: RecordedRequest[] = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname.endsWith("/rest/v1/rpc/tenant_is_active")) {
      return new Response("true", { status: 200, headers: { "Content-Type": "application/json" } });
    }
    const method = (init?.method ?? "GET").toUpperCase();
    const raw = init?.body;
    requests.push({ method, url: url.toString(), body: typeof raw === "string" && raw !== "" ? JSON.parse(raw) : undefined });
    const table = url.pathname.split("/rest/v1/")[1] ?? "";
    const data = rows(table, method, url);
    const headers = { "Content-Type": "application/json", "Content-Range": `*/${method === "HEAD" ? count : data.length}` };
    return new Response(method === "HEAD" ? null : JSON.stringify(data), { status: method === "POST" ? 201 : 200, headers });
  };
  return { db: filterTenantDbOverFetch(tenantId, fakeFetch), requests };
}
