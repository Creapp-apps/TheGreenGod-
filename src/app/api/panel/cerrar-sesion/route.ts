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
  const inactividad = new URL(request.url).searchParams.get("motivo") === "inactividad";
  const session = await getVerifiedSession();
  if (session) {
    await closePanelSession({ tenantId: session.tenantId, userId: session.id, sessionId: session.sessionId ?? null, reason: inactividad ? "inactividad_web" : "cierre_sesion" });
  }
  await (await createServerClient()).auth.signOut();
  const res = NextResponse.redirect(new URL(`/login?aviso=${inactividad ? "inactividad" : "sesion-cerrada"}`, request.url));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
