export const runtime = "nodejs"; // usa node:crypto (cron-auth)
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { COPY } from "@/lib/bot/copy";
import { isBotStateId, type BotStateId } from "@/lib/bot/flow.types";
import { renderPlainText, type OutMessage } from "@/lib/bot/out-message";
import { freshSession } from "@/lib/bot/state-machine";
import { isCronAuthorized } from "@/lib/cron-auth";
import { recordOutbound } from "@/lib/meta/inbox";
import { sendMessageForTenant } from "@/lib/meta/send-for-tenant";
import { LEGACY_INTEGRATION_TENANT_ID } from "@/lib/tenant/constants";
import { getTenantDb } from "@/lib/tenant/db";

// Sin Host ni sesión: hasta la Fase 5 (integraciones por ONG) opera SOLO la ONG dueña de las credenciales de
// WhatsApp (LEGACY_INTEGRATION_TENANT_ID), siempre por getTenantDb.
// Reloj de inactividad del bot: a los 30 min sin respuesta avisa; 5 min después cierra.
// Cada paso se RECLAMA con un único UPDATE condicional, así dos ejecuciones simultáneas
// no mandan el mismo mensaje dos veces. No se registran ids, textos ni teléfonos.

const MIN = 60_000;
const NUDGE_AFTER_MS = 30 * MIN;
const CLOSE_AFTER_NUDGE_MS = 5 * MIN;
const WINDOW_MS = 23 * 60 * MIN; // ventana de 24 h de WhatsApp con margen
const CLOSE_WINDOW_MS = 24 * 60 * MIN; // el cierre solo si la ventana sigue abierta
const MAX_WAIT_MS = 2 * 60 * MIN; // una espera más vieja no vale el aviso
const QUIET_NUDGE_MS = 30 * MIN; // último mensaje del paciente (evita pisar una respuesta en vuelo)
const QUIET_CLOSE_MS = 5 * MIN;
const BATCH = 50;

type Candidate = { id: string; external_id: string; bot_state?: string | null };

/** Estado guardado antes del cierre (solo el nombre del estado); sin marca si no se puede leer o no es un estado conocido. */
function stateBeforeClose(raw: string | null | undefined): BotStateId | undefined {
  if (!raw) return undefined;
  try {
    const st = (JSON.parse(raw) as { state?: unknown } | null)?.state;
    return isBotStateId(st) ? st : undefined;
  } catch {
    return undefined;
  }
}

type Delivery = "ok" | "sendFailed" | "recordFailed";

/** Envía y registra el mensaje. Nunca lanza. */
async function deliver(c: Candidate, m: OutMessage): Promise<Delivery> {
  let messageId: string | null = null;
  try {
    const res = await sendMessageForTenant(LEGACY_INTEGRATION_TENANT_ID, "whatsapp", c.external_id, m);
    if (!res.ok) {
      console.error("[cron inactividad] falló un envío");
      return "sendFailed";
    }
    messageId = res.messageId ?? null;
  } catch {
    console.error("[cron inactividad] falló un envío");
    return "sendFailed";
  }
  try {
    await recordOutbound(LEGACY_INTEGRATION_TENANT_ID, { conversationId: c.id, text: renderPlainText(m), messageExternalId: messageId });
  } catch {
    console.error("[cron inactividad] falló un registro");
    return "recordFailed";
  }
  return "ok";
}

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const db = getTenantDb(LEGACY_INTEGRATION_TENANT_ID);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const waitingLimit = new Date(now - NUDGE_AFTER_MS).toISOString();
  const nudgedLimit = new Date(now - CLOSE_AFTER_NUDGE_MS).toISOString();
  const windowLimit = new Date(now - WINDOW_MS).toISOString();
  const closeWindowLimit = new Date(now - CLOSE_WINDOW_MS).toISOString();
  const maxWaitLimit = new Date(now - MAX_WAIT_MS).toISOString();
  const quietNudge = new Date(now - QUIET_NUDGE_MS).toISOString();
  const quietClose = new Date(now - QUIET_CLOSE_MS).toISOString();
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
    .gt("bot_waiting_since", maxWaitLimit)
    .gt("last_inbound_at", windowLimit)
    .lt("last_inbound_at", quietNudge)
    .limit(BATCH);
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
      .gt("bot_waiting_since", maxWaitLimit)
      .gt("last_inbound_at", windowLimit)
      .lt("last_inbound_at", quietNudge)
      .select("id");
    if (error || !claimed?.length) continue;
    const r = await deliver(c, { body: COPY.inactividadAviso });
    if (r === "ok") nudged++;
    else if (r === "sendFailed") {
      // No salió: se libera el reclamo (solo el nuestro) para reintentar en la próxima corrida.
      try {
        const { error: re } = await db
          .from("conversations")
          .update({ bot_nudged_at: null })
          .eq("id", c.id)
          .eq("bot_nudged_at", nowIso);
        if (re) console.error("[cron inactividad] no se pudo liberar un reclamo");
      } catch {
        console.error("[cron inactividad] no se pudo liberar un reclamo");
      }
    }
  }

  // --- Cierre ---
  const { data: toClose, error: e2 } = await db
    .from("conversations")
    .select("id, external_id, bot_state")
    .eq("channel", "whatsapp")
    .eq("bot_active", true)
    .eq("handled_by", "bot")
    .not("bot_waiting_since", "is", null)
    .lt("bot_nudged_at", nudgedLimit)
    .gt("last_inbound_at", closeWindowLimit)
    .lt("last_inbound_at", quietClose)
    .limit(BATCH);
  if (e2) console.error("[cron inactividad] error al buscar cierres");

  for (const c of (toClose ?? []) as Candidate[]) {
    // Marca no sensible: el diagnóstico que escriba al volver se omite del historial (ver runner).
    const closedFrom = stateBeforeClose(c.bot_state);
    const freshState = JSON.stringify({
      ...freshSession(), state: "fin", touchedAt: nowIso, ...(closedFrom ? { closedFrom } : {}),
    });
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
      .gt("last_inbound_at", closeWindowLimit)
      .lt("last_inbound_at", quietClose)
      .select("id");
    if (error || !claimed?.length) continue;
    if ((await deliver(c, { body: COPY.inactividadCierre })) === "ok") closed++;
  }

  if (nudged + closed > 0) console.log(`[cron inactividad] avisos: ${nudged}, cierres: ${closed}`);
  return NextResponse.json({ nudged, closed });
}
