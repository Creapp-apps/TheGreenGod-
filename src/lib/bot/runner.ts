import { createAdminClient } from "@/lib/supabase/admin";
import { recordOutbound } from "@/lib/meta/inbox";
import { sendText } from "@/lib/meta/send";
import { CHANNEL_SOURCE, type Channel } from "@/lib/meta/types";
import type { LeadClassification, LeadStatus } from "@/lib/crm/types";
import { getNode } from "./flow";
import { classifyReply } from "./nlu";
import { advance, type BotEvent, type BotOutcome, type BotSession } from "./state-machine";

const WINDOW_MS = 24 * 3600_000;
const NLU_TIMEOUT_MS = 8_000;
const CONSENT_KIND = "datos_personales_salud";
const CONSENT_TEXT_VERSION = "v1";

const NO_ENTENDIDO: BotEvent = { kind: "intent", intent: "no_entendido" };

type Conv = {
  id: string;
  channel: Channel;
  external_id: string;
  contact_name: string | null;
  last_inbound_at: string | null;
  bot_active: boolean;
  handled_by: "bot" | "human";
  bot_state: string | null;
  contact_id: string | null;
  lead_id: string | null;
};

const CONV_COLS =
  "id, channel, external_id, contact_name, last_inbound_at, bot_active, handled_by, bot_state, contact_id, lead_id";

const freshSession = (): BotSession => ({ state: "inicio", retries: 0, consent: false, answers: {} });

function parseSession(raw: string | null): BotSession | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as BotSession;
    return s && typeof s.state === "string" ? { ...s, answers: s.answers ?? {} } : null;
  } catch {
    return null;
  }
}

/** Texto del nodo + opciones numeradas (el NLU entiende "2", label, etc.). */
function render(reply: string, state: BotSession["state"]): string {
  const opts = getNode(state).options;
  if (!opts || opts.length < 2) return reply;
  return `${reply}\n\n${opts.map((o, i) => `${i + 1}. ${o.label}`).join("\n")}`;
}

/** NLU acotado: si tarda o falla, cuenta como "no entendido". */
async function classifyBounded(text: string, session: BotSession): Promise<BotEvent> {
  const node = getNode(session.state);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ev = await Promise.race([
      classifyReply({ text, options: node.options }),
      new Promise<BotEvent>((resolve) => {
        timer = setTimeout(() => resolve(NO_ENTENDIDO), NLU_TIMEOUT_MS);
      }),
    ]);
    // Nodos de texto libre (salud/provincia): lo no reconocido ES la respuesta.
    if (node.collects && ev.kind === "intent" && ev.intent === "no_entendido" && text.trim()) {
      return { kind: "text", text };
    }
    return ev;
  } catch {
    return NO_ENTENDIDO;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Clasificación determinista en `clasificacion` a partir de session.answers:
 *  - calificado: salud positiva (diagnóstico/médico) + tipo de trámite + provincia.
 *  - falta_requisito: cualquier otro caso.
 */
export function classify(session: BotSession): "calificado" | "falta_requisito" {
  const a = session.answers;
  return a.salud === "si" && !!a.tipo && !!a.provincia ? "calificado" : "falta_requisito";
}

export async function runBot(conversationId: string, inboundText: string | null): Promise<void> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("conversations").select(CONV_COLS).eq("id", conversationId).single();
  if (error || !data) throw new Error(`runBot: conversación no encontrada (${error?.message ?? "sin data"})`);
  const conv = data as Conv;

  if (!conv.bot_active || conv.handled_by === "human") return;

  const stored = parseSession(conv.bot_state);
  const prev = stored ?? freshSession();
  const isFresh = !stored;

  // Evento: sesión nueva => arranca por el saludo; si no, NLU sobre el texto.
  let event: BotEvent;
  if (isFresh) event = { kind: "option", optionId: "continuar" };
  else if (inboundText && inboundText.trim()) event = await classifyBounded(inboundText, prev);
  else event = NO_ENTENDIDO;

  let outcome: BotOutcome = advance(prev, event);
  const replies: string[] = [];
  if (isFresh) replies.push(getNode("inicio").prompt);
  if (outcome.reply) replies.push(outcome.reply);

  // Acumula efectos de todos los pasos (incluye el auto-avance de clasificación).
  let leadUpdate: { status?: LeadStatus; classification?: LeadClassification } = { ...outcome.leadUpdate };
  const sensitive: { kind: string; value: string }[] = [];
  const noteSensitive = (o: BotOutcome) => {
    if (o.storeSensitive) sensitive.push(o.storeSensitive);
  };
  noteSensitive(outcome);
  let handoff = !!outcome.handoff;

  // Marca no sensible de salud (para clasificar) sin guardar el contenido.
  const withHealthFlag = (o: BotOutcome): BotOutcome => {
    if (o.storeSensitive?.kind !== "salud") return o;
    const positive = !/^\s*no\b/i.test(o.storeSensitive.value);
    return { ...o, session: { ...o.session, answers: { ...o.session.answers, salud: positive ? "si" : "no" } } };
  };
  outcome = withHealthFlag(outcome);

  // clasificacion no espera input: se resuelve de inmediato.
  if (outcome.session.state === "clasificacion") {
    const next = advance(outcome.session, { kind: "option", optionId: classify(outcome.session) });
    if (next.reply) replies.push(next.reply);
    leadUpdate = { ...leadUpdate, ...next.leadUpdate };
    handoff = handoff || !!next.handoff;
    outcome = next;
  }
  if (handoff) leadUpdate = { ...leadUpdate, status: "handoff" };

  const session = outcome.session;
  const consentJustGiven = session.consent && !prev.consent;
  const needsContact = consentJustGiven || Object.keys(leadUpdate).length > 0;

  // Contacto + lead.
  let { contact_id: contactId, lead_id: leadId } = conv;
  const convPatch: Record<string, unknown> = {
    bot_state: JSON.stringify(session),
    bot_active: !handoff,
  };
  if (needsContact && !contactId) {
    const { data: c, error: ce } = await admin
      .from("contacts")
      .insert({
        display_name: conv.contact_name,
        phone: conv.channel === "whatsapp" ? conv.external_id : null,
      })
      .select("id")
      .single();
    if (ce || !c) throw new Error(`runBot: contacts insert: ${ce?.message ?? "sin data"}`);
    contactId = (c as { id: string }).id;
    convPatch.contact_id = contactId;
  }
  if (Object.keys(leadUpdate).length > 0 && !leadId) {
    const { data: l, error: le } = await admin
      .from("leads")
      .insert({ contact_id: contactId, channel_source: CHANNEL_SOURCE[conv.channel] })
      .select("id")
      .single();
    if (le || !l) throw new Error(`runBot: leads insert: ${le?.message ?? "sin data"}`);
    leadId = (l as { id: string }).id;
    convPatch.lead_id = leadId;
  }
  if (handoff) convPatch.handled_by = "human";

  await admin.from("conversations").update(convPatch).eq("id", conv.id);

  if (leadId && Object.keys(leadUpdate).length > 0) {
    await admin.from("leads").update(leadUpdate).eq("id", leadId);
  }

  if (consentJustGiven && contactId) {
    await admin
      .from("consents")
      .insert({ contact_id: contactId, kind: CONSENT_KIND, text_version: CONSENT_TEXT_VERSION });
  }

  // Datos sensibles: SOLO con consentimiento vigente. Van a leads.notes.
  if (sensitive.length > 0 && session.consent && leadId) {
    const { data: l } = await admin.from("leads").select("notes").eq("id", leadId).single();
    const base = (l as { notes: string | null } | null)?.notes;
    const lines = sensitive.map((s) => `${s.kind}: ${s.value}`);
    await admin
      .from("leads")
      .update({ notes: [base, ...lines].filter(Boolean).join("\n") })
      .eq("id", leadId);
  }

  // Respuesta.
  const text = replies.length ? render(replies.join("\n\n"), session.state) : null;
  if (!text) return;
  if (conv.channel === "whatsapp") {
    const last = conv.last_inbound_at ? new Date(conv.last_inbound_at).getTime() : 0;
    if (Date.now() - last > WINDOW_MS) return; // fuera de ventana de 24h: texto libre no permitido
  }
  const res = await sendText(conv.channel, conv.external_id, text);
  if (!res.ok) {
    console.error("[bot] sendText falló", res.error);
    return;
  }
  await recordOutbound({ conversationId: conv.id, text, messageExternalId: res.messageId ?? null });
}

/** Resuelve la conversación por canal+external_id y corre el bot. */
export async function maybeRunBot(channel: Channel, externalId: string, inboundText: string | null): Promise<void> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("conversations")
    .select("id")
    .eq("channel", channel)
    .eq("external_id", externalId)
    .maybeSingle();
  if (!data) return;
  await runBot((data as { id: string }).id, inboundText);
}
