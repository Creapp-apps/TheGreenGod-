export const runtime = "nodejs"; // usa node:crypto (cron-auth)
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { pollInstagram } from "@/lib/meta/instagram-poll";

// Respaldo del webhook de Instagram (ver instagram-poll.ts). Se apaga con IG_POLLING=off
// cuando el webhook de Meta entregue los mensajes por sí solo.
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (process.env.IG_POLLING === "off") {
    return NextResponse.json({ skipped: true });
  }
  try {
    const processed = await pollInstagram();
    return NextResponse.json({ processed });
  } catch (e) {
    console.error("[instagram-sync]", e instanceof Error ? e.message : "error");
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
