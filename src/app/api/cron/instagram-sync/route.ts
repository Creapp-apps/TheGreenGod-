export const runtime = "nodejs"; // usa node:crypto (cron-auth)
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { getMetaCreds } from "@/lib/integrations/meta";
import { pollInstagram } from "@/lib/meta/instagram-poll";
import { LEGACY_INTEGRATION_TENANT_ID } from "@/lib/tenant/constants";

// Respaldo del webhook de Instagram (ver instagram-poll.ts). Sin Host ni sesión: por ahora sondea solo la ONG
// legada, con sus credenciales de tenant_integrations. Sin integración conectada o sin cuenta de Instagram no hace nada.
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return new Response("Unauthorized", { status: 401 });
  }
  try {
    const creds = await getMetaCreds(LEGACY_INTEGRATION_TENANT_ID);
    if (!creds?.igUserId) return NextResponse.json({ skipped: true });
    const processed = await pollInstagram(LEGACY_INTEGRATION_TENANT_ID, creds);
    return NextResponse.json({ processed });
  } catch (e) {
    console.error("[instagram-sync]", e instanceof Error ? e.message : "error");
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
