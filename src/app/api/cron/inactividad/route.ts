export const runtime = "nodejs"; // usa node:crypto (cron-auth)
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { COPY } from "@/lib/bot/copy";
import { isBotStateId, type BotStateId } from "@/lib/bot/flow.types";
import { renderPlainText, type OutMessage } from "@/lib/bot/out-message";
import { freshSession } from "@/lib/bot/state-machine";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runFanout } from "@/lib/cron/fanout";
import { listActiveMetaTenants, markInactivityRun } from "@/lib/integrations/service";
import { recordOutbound } from "@/lib/meta/inbox";
import { sendMessageForTenant } from "@/lib/meta/send-for-tenant";
import { getTenantDb } from "@/lib/tenant/db";

// Sin Host ni sesión: recorre las ONG activas con Meta conectada (listActiveMetaTenants) y procesa cada una aislada
// (runFanout) con su getTenantDb y sus credenciales (sendMessageForTenant). La respuesta lleva solo conteos.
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

type Candidate = { id: string; external_id: string; bot_state?: string | null; lead_id?: string | null };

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

type Delivery = "ok" | "sendFailed" | "blocked" | "recordFailed";

/** Envía y registra el mensaje. Nunca lanza. */
async function deliver(tenantId: string, c: Candidate, m: OutMessage): Promise<Delivery> {
  let messageId: string | null = null;
  try {
    const res = await sendMessageForTenant(tenantId, "whatsapp", c.external_id, m);
    if (!res.ok) {
      // Tope duro o integración caída: no se reintenta cada minuto, se conserva el reclamo.
      if (res.error === "limit_reached" || res.error === "integration_missing") return "blocked";
      console.error("[cron inactividad] falló un envío");
      return "sendFailed";
    }
    messageId = res.messageId ?? null;
  } catch {
    console.error("[cron inactividad] falló un envío");
    return "sendFailed";
  }
  try {
    await recordOutbound(tenantId, { conversationId: c.id, text: renderPlainText(m), messageExternalId: messageId });
  } catch {
    console.error("[cron inactividad] falló un registro");
    return "recordFailed";
  }
  return "ok";
}

/** Una ONG: avisos y cierres. Corta entre conversaciones si vence su tiempo (signal). */
async function processTenant(tenantId: string, signal: AbortSignal): Promise<{ nudged: number; closed: number }> {
  const db = getTenantDb(tenantId);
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
    if (signal.aborted) break;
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
    const r = await deliver(tenantId, c, { body: COPY.inactividadAviso });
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
    .select("id, external_id, bot_state, lead_id")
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
    if (signal.aborted) break;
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
    // Igual que "Cerrar chat": un lead que seguía en handoff deja de figurar como "Pendiente" en la bandeja.
    // Best-effort: si falla, el cierre sigue igual.
    if (c.lead_id) {
      try {
        const { error: le } = await db.from("leads").update({ status: "en_seguimiento" }).eq("id", c.lead_id).eq("status", "handoff");
        if (le) console.error("[cron inactividad] no se pudo actualizar un lead");
      } catch {
        console.error("[cron inactividad] no se pudo actualizar un lead");
      }
    }
    if ((await deliver(tenantId, c, { body: COPY.inactividadCierre })) === "ok") closed++;
  }

  return { nudged, closed };
}

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return new Response("Unauthorized", { status: 401 });
  }

  let tenantIds: string[];
  try {
    // Rotación: las ONG que hace más que no se procesan (o nunca) van primero; las salteadas por presupuesto quedan adelante
    // en la próxima corrida, así con más ONG que tiempo ninguna se posterga para siempre.
    tenantIds = (await listActiveMetaTenants({ rotateBy: "last_inactivity_run_at" })).map((t) => t.tenantId);
  } catch {
    console.error("[cron inactividad] no se pudo listar las ONG");
    return NextResponse.json({ error: "list_failed", nudged: 0, closed: 0, failed: 0, skipped: 0 }, { status: 500 });
  }

  const { results, skipped } = await runFanout({ tenantIds, budgetMs: 45_000, perTenantMs: 20_000, hardDeadlineMs: 55_000 }, processTenant);
  // Se marcan las que corrieron (bien, con error o con timeout): una ONG rota no se queda al frente sin dejar pasar a las demás.
  await markInactivityRun(results.map((r) => r.tenantId));
  let nudged = 0;
  let closed = 0;
  let failed = 0;
  for (const r of results) {
    if (r.ok) {
      nudged += r.value.nudged;
      closed += r.value.closed;
    } else failed++;
  }
  if (nudged + closed + failed + skipped.length > 0) {
    console.log(`[cron inactividad] avisos: ${nudged}, cierres: ${closed}, con error: ${failed}, salteadas: ${skipped.length}`);
  }
  // 500 solo si todas fallaron (Vercel lo marca); una ONG rota no tumba la corrida de las demás.
  const allFailed = tenantIds.length > 0 && failed === tenantIds.length;
  return NextResponse.json({ nudged, closed, failed, skipped: skipped.length }, { status: allFailed ? 500 : 200 });
}
