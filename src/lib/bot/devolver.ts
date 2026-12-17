// «Devolver al bot»: cómo continúa el bot cuando una persona le devuelve el chat. Función pura (sin base ni red).
// Continúa desde el paso en que el bot había quedado (`pausedFrom` si derivó; el propio estado si el equipo solo tomó el chat),
// lo cruza con el borrador (por si el equipo cargó datos a mano) y habla primero solo con una pregunta real pendiente y la ventana abierta.
import { buildResume, hasDraftData } from "@/lib/asociacion/retomar";
import { VENTANA_MS } from "@/lib/asociacion/confirmacion";
import { COPY } from "./copy";
import { nodeMessage } from "./flow";
import { isBotStateId, type BotStateId } from "./flow.types";
import type { OutMessage } from "./out-message";
import { freshSession, isMidFlow, type BotSession } from "./state-machine";

export type PlanDevolucion = {
  /** Sesión ya lista para guardar: reloj renovado, sin reintentos, sin candidata ni `pausedFrom`. */
  session: BotSession;
  /** Lo que el bot dice primero. Vacío si no hay que hablar. */
  messages: OutMessage[];
  /** Hay pregunta real pendiente y la ventana del canal lo permite. */
  habla: boolean;
  /** Texto para la vista previa del botón. */
  descripcion: string;
};

type Draft = Record<string, string | undefined>;

/** Pasos que no se «continúan»: eran una derivación u oferta de persona, o la conversación ya estaba cerrada. */
const SIN_CONTINUAR = new Set<BotStateId>(["handoff", "ofrecer_humano", "otra_consulta", "fin"]);

const esPasoDeDatos = (s: BotStateId) => s.startsWith("a_") && s !== "a_firma" && s !== "a_resumen" && s !== "a_corregir";

function describir(state: BotStateId, session: BotSession): string {
  if (state === "consentimiento") return "Seguirá con: pedir el consentimiento de datos";
  if (state === "asoc_estado") return "Seguirá con: preguntar el estado del REPROCANN";
  if (state === "a_datos") {
    const n = (session.answers.faltan ?? "").split(",").filter(Boolean).length;
    return n ? `Seguirá con: pedir los ${n} datos que faltan` : "Seguirá con: pedir los datos de la asociación";
  }
  if (state === "a_resumen") return "Seguirá con: mostrar el resumen para confirmar";
  if (isMidFlow(state)) return "Seguirá con: repetir la pregunta pendiente de la asociación";
  return "El bot esperará a que la persona escriba";
}

export function planDevolucion(a: { bot: BotSession | null; draft: Draft | null; channel: string; lastInboundAt: string | null; now: Date }): PlanDevolucion {
  const nowIso = a.now.toISOString();
  const last = a.lastInboundAt ? Date.parse(a.lastInboundAt) : NaN;
  const ventana = Number.isFinite(last) && a.now.getTime() - last <= VENTANA_MS;

  // Paso base: el que había antes de derivar, o el estado actual si el equipo solo tomó el chat.
  let base: BotSession | null = a.bot;
  if (a.bot?.state === "handoff") {
    const p = a.bot.pausedFrom;
    base = p && isBotStateId(p.state) ? { state: p.state, retries: 0, consent: p.consent, answers: p.answers ?? {} } : null;
  }
  if (!base || SIN_CONTINUAR.has(base.state)) {
    const session = { ...freshSession(), touchedAt: nowIso };
    return { session, messages: [], habla: false, descripcion: describir("menu", session) };
  }

  let session: BotSession = { state: base.state, retries: 0, consent: base.consent, answers: base.answers ?? {}, touchedAt: nowIso };
  let messages: OutMessage[];

  if (esPasoDeDatos(base.state) && hasDraftData(a.draft)) {
    // El equipo pudo cargar datos a mano: se recalcula desde el primer dato que falta (o el resumen si ya está todo).
    const r = buildResume(a.draft as Draft, a.channel, nowIso);
    session = { ...(JSON.parse(r.session) as BotSession), touchedAt: nowIso };
    messages = r.messages;
  } else if (base.state === "a_resumen" && hasDraftData(a.draft)) {
    const r = buildResume(a.draft as Draft, a.channel, nowIso);
    session = { ...(JSON.parse(r.session) as BotSession), touchedAt: nowIso };
    messages = r.messages;
  } else {
    messages = [{ body: COPY.asoc.retomando }, nodeMessage(base.state, a.channel)];
  }

  const pregunta = isMidFlow(session.state);
  const habla = pregunta && ventana;
  return { session, messages: habla ? messages : [], habla, descripcion: describir(session.state, session) };
}

/** `bot_state` guardado -> sesión (null si no hay, no se puede leer o el estado ya no existe). */
export function parseBotState(raw: string | null): BotSession | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as BotSession;
    return s && isBotStateId(s.state) ? { ...s, answers: s.answers ?? {} } : null;
  } catch {
    return null;
  }
}
