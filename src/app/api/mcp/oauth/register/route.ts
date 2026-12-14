import "server-only";
import { clientIp } from "@/lib/identity/login";
import { registerClient } from "@/lib/mcp/oauth/clients";
import { oauthJson, preflight } from "@/lib/mcp/oauth/http";
import { createLimiter } from "@/lib/mcp/rate-limit";

export const dynamic = "force-dynamic";
const limiter = createLimiter(20, 60_000);

// RFC 7591. No guarda nada ni da permisos: el client_id es el registro firmado.
export async function POST(request: Request) {
  if (!limiter.allow(clientIp(request.headers) ?? "sin-ip")) return oauthJson({ error: "temporarily_unavailable" }, 429, { "Retry-After": "30" });
  const raw = await request.text();
  if (raw.length > 5000) return oauthJson({ error: "invalid_client_metadata" }, 400);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return oauthJson({ error: "invalid_client_metadata" }, 400);
  }
  const r = registerClient(body);
  return r.ok ? oauthJson(r.response, 201) : oauthJson({ error: r.error }, 400);
}
export const OPTIONS = preflight;
