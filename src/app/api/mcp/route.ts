import "server-only";
import { clientIp } from "@/lib/identity/login";
import { authenticate } from "@/lib/mcp/principal";
import { createLimiter } from "@/lib/mcp/rate-limit";
import { handleRpc } from "@/lib/mcp/rpc";
import { ALL_TOOLS } from "@/lib/mcp/tools";
import { getTenant } from "@/lib/tenant/current";

export const dynamic = "force-dynamic";

const MAX_BODY = 100_000;
const limiter = createLimiter(60, 60_000); // llamadas por conexión (un lote de N suma N)
const ipLimiter = createLimiter(240, 60_000); // pedidos por IP, antes de tocar la base
const failLimiter = createLimiter(20, 60_000); // credenciales inválidas por IP

const HEADERS = { "Cache-Control": "no-store", Vary: "Host, Authorization" };
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...HEADERS, ...extra } });

const MESSAGES: Record<string, string> = {
  no_autorizado: "Falta la credencial o no es válida.",
  vencida: "La conexión venció o fue revocada. Generá una nueva en la sección MCP del panel.",
  desactivado: "La conexión MCP está desactivada para esta organización.",
  cuenta_inactiva: "La cuenta de esta conexión no está activa.",
  pendiente: "Falta autorizar la conexión en el navegador.",
};

/** Servidor MCP (transporte HTTP, sin estado). La ONG sale del Host; la identidad, de la credencial de la conexión. */
export async function POST(request: Request): Promise<Response> {
  let tenantId: string;
  try {
    tenantId = (await getTenant()).id;
  } catch {
    return json({ error: "no_encontrado" }, 404);
  }

  const ip = clientIp(request.headers) ?? "sin-ip";
  const tooMany = () => json({ error: "demasiados_pedidos", message: "Demasiados pedidos: esperá un momento." }, 429, { "Retry-After": "30" });
  if (!ipLimiter.allow(`${tenantId}:${ip}`) || failLimiter.over(`${tenantId}:${ip}`)) return tooMany();

  const auth = await authenticate({ tenantId, authorization: request.headers.get("authorization") });
  if (!auth.ok && auth.code !== "pendiente") {
    if (auth.code === "no_autorizado") failLimiter.allow(`${tenantId}:${ip}`);
    return json({ error: auth.code, message: MESSAGES[auth.code] }, auth.status, auth.status === 401 ? { "WWW-Authenticate": `Bearer realm="mcp", resource_metadata="${new URL(request.url).origin}/.well-known/oauth-protected-resource/api/mcp"` } : {});
  }
  const connectionId = auth.ok ? auth.connection.id : (auth.connection?.id ?? "");

  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "demasiado_grande" }, 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido" } }, 400);
  }
  if (!limiter.allow(connectionId || "anon", Date.now(), Array.isArray(body) ? Math.max(1, body.length) : 1)) return tooMany();

  const origin = new URL(request.url).origin;
  const connectUrl = `${origin}/admin/mcp/conexion/${auth.ok ? auth.connection.id : (auth.connection?.id ?? "")}`;
  const out = await handleRpc({ body, auth, tools: ALL_TOOLS, ip: clientIp(request.headers), connectUrl, client: request.headers.get("user-agent") });
  if (out.json === null) return new Response(null, { status: out.status, headers: HEADERS });
  return json(out.json, out.status);
}

const notAllowed = () => new Response(null, { status: 405, headers: { Allow: "POST", ...HEADERS } });
export async function GET(): Promise<Response> {
  return notAllowed();
}
export async function DELETE(): Promise<Response> {
  return notAllowed();
}
