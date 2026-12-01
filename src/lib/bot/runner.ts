import { createAdminClient } from "@/lib/supabase/admin";
import { recordOutbound } from "@/lib/meta/inbox";
import { sendText } from "@/lib/meta/send";
import { CHANNEL_SOURCE, type Channel } from "@/lib/meta/types";
import type { LeadClassification, LeadStatus } from "@/lib/crm/types";
import { getNode } from "./flow";
import { describeBusinessHours, isWithinBusinessHours, type BusinessHours } from "./hours";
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

/** "no", "ninguno/a", "nada" => respuesta de salud negativa. */
const NEGATIVE_HEALTH = /^\s*(no|ningun[oa]?|nada)\b/i;

/** Config de horario; sin fila (o con error) => null => siempre abierto. */
async function loadBusinessHours(admin: ReturnType<typeof createAdminClient>): Promise<BusinessHours | null> {
  try {
    const { data } = await admin.from("business_settings").select("value").eq("key", "business_hours").maybeSingle();
    const v = (data as { value?: BusinessHours } | null)?.value;
    if (!v || typeof v.tz !== "string" || !v.days) return null;
    new Intl.DateTimeFormat(undefined, { timeZone: v.tz }); // tz inválida => RangeError => null
    return v;
  } catch {
    return null;
  }
}

const outOfHoursReply = (cfg: BusinessHours) =>
  `Gracias. En este momento estamos fuera del horario de atención (${describeBusinessHours(cfg)}). ` +
  "Una persona de nuestro equipo retomará tu caso dentro del horario de atención y se pondrá en contacto con vos.";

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

export async function runBot(conversationId: string, inboundText: string | null, optionId?: string | null): Promise<void> {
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
  if (isFresh) {
    // Un pedido de humano en el primer mensaje escala de una; si no, saludo/menú.
    const first = inboundText && inboundText.trim() ? await classifyBounded(inboundText, prev) : null;
    event =
      first?.kind === "intent" && first.intent === "humano"
        ? first
        : { kind: "option", optionId: "continuar" };
  } else if (inboundText && inboundText.trim()) event = await classifyBounded(inboundText, prev);
  else event = NO_ENTENDIDO;

  let outcome: BotOutcome = advance(prev, event);
  const replies: string[] = [];
  if (isFresh && !outcome.handoff) replies.push(getNode("inicio").prompt);
  if (outcome.reply) replies.push(outcome.reply);

  // Acumula efectos de todos los pasos (incluye el auto-avance de clasificación).
  let leadUpdate: { status?: LeadStatus; classification?: LeadClassification } = { ...outcome.leadUpdate };
  let handoff = !!outcome.handoff;

  // Salud: el texto crudo se usa SOLO acá para derivar un flag si/no (Ley 25.326);
  // nunca se persiste (ya queda en messages, staff-only por RLS).
  const withHealthFlag = (o: BotOutcome): BotOutcome => {
    if (o.storeSensitive?.kind !== "salud") return o;
    const positive = !NEGATIVE_HEALTH.test(o.storeSensitive.value);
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
  if (handoff) {
    leadUpdate = { ...leadUpdate, status: "handoff" };
    // Fuera de horario: el lead queda en cola (status handoff) y el aviso lo aclara.
    const hours = await loadBusinessHours(admin);
    let closed = false;
    try {
      closed = !!hours && !isWithinBusinessHours(new Date(), hours);
    } catch {
      closed = false; // un error de horario nunca corta el handoff
    }
    if (hours && closed) {
      // La respuesta de handoff es siempre la última acumulada: se reemplaza por el aviso de horario.
      const msg = outOfHoursReply(hours);
      if (replies.length) replies[replies.length - 1] = msg;
      else replies.push(msg);
    }
  }

  const session = outcome.session;
  const consentJustGiven = session.consent && !prev.consent;
  const needsContact = consentJustGiven || Object.keys(leadUpdate).length > 0;

  // Escrituras en la base (contacto, lead, consentimiento, estado). Se ejecutan DESPUÉS del
  // envío: si Meta rechaza el mensaje, el paciente no lo vio y el estado no debe avanzar
  // (si no, los reintentos acumulados lo derivan a humano sin haber visto nada).
  const persist = async () => {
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

    // Orden: primero evidencia (consents) y lead; recién después el estado de la
    // conversación, así un fallo no deja bot_state avanzado ni consent marcado.
    if (leadId && Object.keys(leadUpdate).length > 0) {
      const { error: lue } = await admin.from("leads").update(leadUpdate).eq("id", leadId);
      if (lue) throw new Error(`runBot: leads update: ${lue.message}`);
    }

    if (consentJustGiven && contactId) {
      const { error: cerr } = await admin
        .from("consents")
        .insert({ contact_id: contactId, kind: CONSENT_KIND, text_version: CONSENT_TEXT_VERSION });
      if (cerr) throw new Error(`runBot: consents insert: ${cerr.message}`);
    }

    const { error: upErr } = await admin.from("conversations").update(convPatch).eq("id", conv.id);
    if (upErr) throw new Error(`runBot: conversations update: ${upErr.message}`);
  };

  // Respuesta.
  const text = replies.length ? render(replies.join("\n\n"), session.state) : null;
  let delivered: { messageId: string | null } | null = null;
  const outsideWindow =
    conv.channel === "whatsapp" &&
    Date.now() - (conv.last_inbound_at ? new Date(conv.last_inbound_at).getTime() : 0) > WINDOW_MS; // texto libre no permitido
  if (text && !outsideWindow) {
    const res = await sendText(conv.channel, conv.external_id, text);
    if (!res.ok) {
      console.error("[bot] sendText falló", res.error);
      // Envío fallido: no se avanza el estado. Salvo la derivación a humano, que se guarda
      // igual para que el equipo vea el lead en la bandeja.
      if (!handoff) return;
    } else {
      delivered = { messageId: res.messageId ?? null };
    }
  }

  await persist();
  if (text && delivered) {
    await recordOutbound({ conversationId: conv.id, text, messageExternalId: delivered.messageId });
  }
}

/** Resuelve la conversación por canal+external_id y corre el bot. */
export async function maybeRunBot(channel: Channel, externalId: string, inboundText: string | null, optionId?: string | null): Promise<void> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("conversations")
    .select("id")
    .eq("channel", channel)
    .eq("external_id", externalId)
    .maybeSingle();
  if (!data) return;
  await runBot((data as { id: string }).id, inboundText, optionId);
}
