import { COPY } from "./copy";
import type { BotOption } from "./flow.types";
import type { InterpretResult } from "./interpreter";
import type { OutMessage } from "./out-message";
import { confirmMessage } from "./pending";
import { retry, toHandoff, welcomeOutcome, type BotEvent, type BotOutcome, type BotSession } from "./state-machine";

/**
 * Qué hacer con lo que interpretó el modelo:
 * - `event`: se sigue por el camino normal del runner (con `bridge` antepuesto si lo trae);
 * - `outcome`: ya está resuelto (candidata pendiente, urgencia, fuera de tema).
 * `null`: el resultado no sirve (opción inexistente) y se usa el camino de siempre.
 */
export type InterpretPlan = { event: BotEvent; bridge?: string } | { outcome: BotOutcome };

type PlanInput = {
  prev: BotSession;
  options: BotOption[];
  channel: string;
  nowIso: string;
  /** Sesión nueva: el paciente todavía no vio el menú. */
  isNew: boolean;
  /** Paso actual re-renderizado (los t_* con datos frescos). */
  renderCurrent: () => Promise<OutMessage[]>;
};

/** Antepone el puente (mensaje propio, nunca con texto de la persona). */
export const withBridge = (o: BotOutcome, bridge?: string): BotOutcome =>
  bridge && !o.handoff ? { ...o, out: [{ body: bridge }, ...o.out] } : o;

export async function planInterpretation(r: InterpretResult, a: PlanInput): Promise<InterpretPlan | null> {
  // Seguridad primero: urgencia y pedido de persona no dependen de la confianza.
  if (r.kind === "urgencia") return { outcome: toHandoff(a.prev, COPY.interprete.urgencia) };
  if (r.kind === "humano") return { event: { kind: "intent", intent: "humano" } };

  if (r.kind === "opcion" && r.confianza !== "baja") {
    const opt = a.options.find((o) => o.id === r.optionId);
    if (!opt) return null;
    // El consentimiento de datos de salud nunca se registra por inferencia del modelo: «alta» se trata como «media».
    const confianza = a.prev.state === "consentimiento" ? "media" : r.confianza;
    if (confianza === "alta") return { event: { kind: "option", optionId: opt.id }, bridge: r.puente };
    // Media: se pregunta «¿quisiste decir…?» y la candidata queda en la sesión (estado menu si es nueva).
    const base = a.isNew ? welcomeOutcome(a.channel) : { session: a.prev, out: [], effects: [] };
    return {
      outcome: {
        ...base,
        session: { ...base.session, pending: { optionId: opt.id, label: opt.label, state: base.session.state, at: a.nowIso } },
        out: [...base.out, confirmMessage(opt.label)],
      },
    };
  }

  if (r.kind === "tema" && r.confianza !== "baja" && r.topic) return { event: { kind: "topic", topic: r.topic }, bridge: r.puente };

  // Fuera de tema o baja confianza: puente + el paso actual; suma un reintento (al tope deriva, sin puente).
  // Si el modelo no dio una puente válida, se usa la frase fija (acá siempre hay opciones: menú o paso de botones).
  const puente = r.puente ?? COPY.interprete.puenteFijo;
  if (a.isNew) {
    const w = welcomeOutcome(a.channel);
    return { outcome: { ...w, out: [{ body: puente }, ...w.out] } };
  }
  const o = retry(a.prev, a.channel);
  if (o.handoff) return { outcome: o };
  return { outcome: { ...o, out: [{ body: puente }, ...(await a.renderCurrent())] } };
}
