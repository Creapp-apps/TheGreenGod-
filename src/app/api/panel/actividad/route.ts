import "server-only";
import { NextResponse } from "next/server";
import { getVerifiedSession } from "@/lib/auth/roles";
import { isMobileRequest } from "@/lib/mcp/mobile-device";
import { checkPanelActivity, closePanelSession } from "@/lib/mcp/session-guard";
import { createServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Latido del panel: el navegador avisa que la persona sigue ahí. El servidor decide si la sesión venció:
 * si venció, se cierra la sesión y se revocan sus conexiones MCP (un latido tardío no la revive).
 */
export async function POST(request: Request): Promise<Response> {
  if (request.headers.get("sec-fetch-site") === "cross-site") return json({ error: "prohibido" }, 403);
  const session = await getVerifiedSession();
  if (!session) return json({ expired: true }, 401);
  const r = await checkPanelActivity({ tenantId: session.tenantId, userId: session.id, sessionId: session.sessionId ?? null, touch: true, mobile: isMobileRequest(request.headers) });
  if (r.expired) {
    await closePanelSession({ tenantId: session.tenantId, userId: session.id, sessionId: session.sessionId ?? null, reason: "inactividad_web" });
    await (await createServerClient()).auth.signOut();
    return json({ expired: true }, 401);
  }
  return json({ ok: true, sessionIdleMin: r.sessionIdleMin });
}
