import { oauthJson, originOf, preflight } from "@/lib/mcp/oauth/http";
import { resourceUrl } from "@/lib/mcp/oauth/flow";

export const dynamic = "force-dynamic";

// RFC 9728: dónde está el servidor de autorización de este recurso (es el mismo origen).
export async function GET(request: Request) {
  const origin = originOf(request);
  return oauthJson({ resource: resourceUrl(origin), authorization_servers: [origin], bearer_methods_supported: ["header"], resource_name: "Plataforma (MCP)" });
}
export const OPTIONS = preflight;
