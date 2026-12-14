import "server-only";
import { clientIp } from "@/lib/identity/login";
import { oauthJson, originOf, preflight } from "@/lib/mcp/oauth/http";
import { redeemCode } from "@/lib/mcp/oauth/redeem";
import { createLimiter } from "@/lib/mcp/rate-limit";
import { getTenant } from "@/lib/tenant/current";

export const dynamic = "force-dynamic";
const limiter = createLimiter(30, 60_000);

// Canje del código de autorización (OAuth 2.1, cliente público + PKCE). Sin refresh token.
export async function POST(request: Request) {
  let tenantId: string;
  try {
    tenantId = (await getTenant()).id;
  } catch {
    return oauthJson({ error: "invalid_request" }, 404);
  }
  if (!limiter.allow(`${tenantId}:${clientIp(request.headers) ?? "sin-ip"}`)) return oauthJson({ error: "temporarily_unavailable" }, 429, { "Retry-After": "30" });
  const raw = await request.text();
  if (raw.length > 8000) return oauthJson({ error: "invalid_request" }, 400);
  const form: Record<string, string | undefined> = {};
  new URLSearchParams(raw).forEach((v, k) => {
    if (form[k] === undefined) form[k] = v;
  });
  const r = await redeemCode({ tenantId, form, origin: originOf(request) });
  return oauthJson(r.body, r.status);
}
export const OPTIONS = preflight;
