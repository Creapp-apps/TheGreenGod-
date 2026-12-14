import { oauthJson, originOf, preflight } from "@/lib/mcp/oauth/http";

export const dynamic = "force-dynamic";

// RFC 8414. Cliente público con PKCE S256 y registro dinámico; sin refresh token.
export async function GET(request: Request) {
  const o = originOf(request);
  return oauthJson({
    issuer: o,
    authorization_endpoint: `${o}/admin/mcp/autorizar`,
    token_endpoint: `${o}/api/mcp/oauth/token`,
    registration_endpoint: `${o}/api/mcp/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
  });
}
export const OPTIONS = preflight;
