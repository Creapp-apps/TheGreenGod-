export const runtime = "nodejs"; // usa node:crypto (cron-auth)

import { NextResponse } from "next/server";
import { COPY } from "@/lib/bot/copy";
import { renderPlainText, type OutMessage } from "@/lib/bot/out-message";
import { freshSession } from "@/lib/bot/state-machine";
import { isCronAuthorized } from "@/lib/cron-auth";
import { recordOutbound } from "@/lib/meta/inbox";
import { sendMessage } from "@/lib/meta/send";
import { createAdminClient } from "@/lib/supabase/admin";

// Reloj de inactividad del bot: a los 30 min sin respuesta avisa; 5 min después cierra.
// Cada paso se RECLAMA con un único UPDATE condicional, así dos ejecuciones simultáneas
// no mandan el mismo mensaje dos veces. No se registran ids, textos ni teléfonos.

const MIN = 60_000;
const NUDGE_AFTER_MS = 30 * MIN;
const CLOSE_AFTER_NUDGE_MS = 5 * MIN;
const WINDOW_MS = 23 * 60 * MIN; // ventana de 24 h de WhatsApp con margen

type Candidate = { id: string; external_id: string };

/** Envía y registra el mensaje; true solo si salió. Nunca lanza. */
async function deliver(c: Candidate, m: OutMessage): Promise<boolean> {
  try {
    const res = await sendMessage("whatsapp", c.external_id, m);
    if (!res.ok) {
      console.error("[cron inactividad] falló un envío");
      return false;
    }
    await recordOutbound({
      conversationId: c.id,
      text: renderPlainText(m),
      messageExternalId: res.messageId ?? null,
    });
    return true;
  } catch {
    console.error("[cron inactividad] falló un envío");
    return false;
  }
}

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const db = createAdminClient();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const waitingLimit = new Date(now - NUDGE_AFTER_MS).toISOString();
  const nudgedLimit = new Date(now - CLOSE_AFTER_NUDGE_MS).toISOString();
  const windowLimit = new Date(now - WINDOW_MS).toISOString();
  let nudged = 0;
  let closed = 0;

  // --- Aviso ---
  const { data: toNudge, error: e1 } = await db
    .from("conversations")
    .select("id, external_id")
    .eq("channel", "whatsapp")
    .eq("bot_active", true)
    .eq("handled_by", "bot")
    .lt("bot_waiting_since", waitingLimit)
    .is("bot_nudged_at", null)
    .gt("last_inbound_at", windowLimit);
  if (e1) console.error("[cron inactividad] error al buscar avisos");

  for (const c of (toNudge ?? []) as Candidate[]) {
    const { data: claimed, error } = await db
      .from("conversations")
      .update({ bot_nudged_at: nowIso })
      .eq("id", c.id)
      .eq("channel", "whatsapp")
      .eq("bot_active", true)
      .eq("handled_by", "bot")
      .is("bot_nudged_at", null)
      .lt("bot_waiting_since", waitingLimit)
      .gt("last_inbound_at", windowLimit)
      .select("id");
    if (error || !claimed?.length) continue;
    if (await deliver(c, { body: COPY.inactividadAviso })) nudged++;
  }

  // --- Cierre ---
  const { data: toClose, error: e2 } = await db
    .from("conversations")
    .select("id, external_id")
    .eq("channel", "whatsapp")
    .eq("bot_active", true)
    .eq("handled_by", "bot")
    .not("bot_waiting_since", "is", null)
    .lt("bot_nudged_at", nudgedLimit);
  if (e2) console.error("[cron inactividad] error al buscar cierres");

  const freshState = JSON.stringify({ ...freshSession(), touchedAt: nowIso });
  for (const c of (toClose ?? []) as Candidate[]) {
    const { data: claimed, error } = await db
      .from("conversations")
      .update({ bot_state: freshState, bot_waiting_since: null, bot_nudged_at: null })
      .eq("id", c.id)
      .eq("channel", "whatsapp")
      .eq("bot_active", true)
      .eq("handled_by", "bot")
      .not("bot_waiting_since", "is", null)
      .not("bot_nudged_at", "is", null)
      .lt("bot_nudged_at", nudgedLimit)
      .select("id");
    if (error || !claimed?.length) continue;
    if (await deliver(c, { body: COPY.inactividadCierre })) closed++;
  }

  console.log(`[cron inactividad] avisos: ${nudged}, cierres: ${closed}`);
  return NextResponse.json({ nudged, closed });
}
