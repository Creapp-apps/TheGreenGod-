import "server-only";

// Respuestas de los endpoints públicos de OAuth: sin caché, y abiertas a clientes en navegador (no usan cookies).
export const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version" };
export const oauthJson = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Host", ...CORS, ...extra } });
export const preflight = () => new Response(null, { status: 204, headers: { ...CORS, "Access-Control-Max-Age": "600" } });
export const originOf = (request: Request) => new URL(request.url).origin;
