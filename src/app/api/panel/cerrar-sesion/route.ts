import "server-only";
import { NextResponse } from "next/server";
import { getVerifiedSession } from "@/lib/auth/roles";
import { closePanelSession } from "@/lib/mcp/session-guard";
import { createServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Cierre de sesión por navegación (el panel redirige acá cuando la sesión venció por inactividad).
 * Revoca las conexiones MCP, cierra la sesión y vuelve al login. El destino es fijo: no hay parámetro de redirección.
 */
export async function GET(request: Request): Promise<Response> {
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response("Prohibido", { status: 403 });
  const inactividad = new URL(request.url).searchParams.get("motivo") === "inactividad";
  const session = await getVerifiedSession();
  if (session) {
    try {
      await closePanelSession({ tenantId: session.tenantId, userId: session.id, sessionId: session.sessionId ?? null, reason: inactividad ? "inactividad_web" : "cierre_sesion" });
    } catch {
      // Si falla la base igual se cierra la sesión (las conexiones MCP se cortan solas por su propia vigencia).
      console.error("[panel] no se pudo revocar al cerrar sesión");
    }
  }
  await (await createServerClient()).auth.signOut({ scope: "local" });
  const res = NextResponse.redirect(new URL(`/login?aviso=${inactividad ? "inactividad" : "sesion-cerrada"}`, request.url));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
