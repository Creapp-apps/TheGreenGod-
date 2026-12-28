import { COPY } from "./copy";
import type { TopicId } from "./nlu";
import type { BotOption } from "./flow.types";
import type { InterpretResult } from "./interpreter";
import type { OutMessage } from "./out-message";
import { confirmMessage } from "./pending";
import { retry, welcomeOutcome, type BotEvent, type BotOutcome, type BotSession } from "./state-machine";

/**
 * Qué hacer con lo que interpretó el modelo:
 * - `event`: se sigue por el camino normal del runner (con `bridge` antepuesto si lo trae). `respuesta`
 *   (modo conversacional, solo en temas): la respuesta del modelo ya validada; el runner la fusiona con el mensaje fijo del tema;
 * - `outcome`: ya está resuelto (candidata pendiente, fuera de tema).
 * `null`: el resultado no sirve (opción inexistente) y se usa el camino de siempre.
 */
export type InterpretPlan = { event: BotEvent; bridge?: string; respuesta?: string } | { outcome: BotOutcome };

type PlanInput = {
  prev: BotSession;
  options: BotOption[];
  channel: string;
  nowIso: string;
  /** Sesión nueva: el paciente todavía no vio el menú. */
  isNew: boolean;
  /** Paso actual re-renderizado (los t_* con datos frescos). */
  renderCurrent: () => Promise<OutMessage[]>;
  /** Tema que dice el texto por palabras clave: si el modelo duda («fuera de tema»), esa respuesta fija gana a un «Te entiendo…» vacío. */
  keywordTopic?: TopicId | null;
};

/** Antepone el puente (mensaje propio, nunca con texto de la persona). */
export const withBridge = (o: BotOutcome, bridge?: string): BotOutcome =>
  bridge && !o.handoff ? { ...o, out: [{ body: bridge }, ...o.out] } : o;

export async function planInterpretation(r: InterpretResult, a: PlanInput): Promise<InterpretPlan | null> {
  // Seguridad primero: el pedido de persona (o una situación que el bot no atiende) no depende de la confianza.
  if (r.kind === "humano") return { event: { kind: "intent", intent: "humano" } };

  if (r.kind === "opcion" && r.confianza !== "baja") {
    const opt = a.options.find((o) => o.id === r.optionId);
    if (!opt) return null;
    // El consentimiento de datos de salud nunca se registra por inferencia del modelo: «alta» se trata como «media».
    const confianza = a.prev.state === "consentimiento" ? "media" : r.confianza;
    // Con respuesta conversacional válida, ella es el mensaje de apertura (en lugar de la puente).
    // Sin la puente de relleno («Entiendo perfecto lo que buscás, avancemos») antes de la misma pregunta de menú: dos burbujas por turno.
    // La respuesta conversacional (contenido real) sí se conserva.
    if (confianza === "alta") return { event: { kind: "option", optionId: opt.id }, ...(r.respuesta ? { bridge: r.respuesta } : {}) };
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

  if (r.kind === "tema" && r.confianza !== "baja" && r.topic) {
    const event: BotEvent = { kind: "topic", topic: r.topic };
    return r.respuesta ? { event, respuesta: r.respuesta } : { event, bridge: r.puente };
  }

  // Respuesta propia de la ONG (bloque [propia:…] de la base): se contesta y sigue el paso actual, sin reintento ni derivación.
  // `info` sin respuesta válida (validador, modo conversacional apagado, sin base) cae acá abajo, igual que fuera de tema.
  if (r.kind === "info" && r.confianza !== "baja" && r.respuesta) {
    if (a.isNew) {
      const w = welcomeOutcome(a.channel);
      return { outcome: { ...w, out: [{ body: r.respuesta }, ...w.out] } };
    }
    return { outcome: { session: a.prev, out: [{ body: r.respuesta }, ...(await a.renderCurrent())], effects: [] } };
  }

  // Fuera de tema o baja confianza: puente + el paso actual; suma un reintento (al tope deriva, sin puente).
  // Si el modelo no dio una puente válida, se usa la frase fija (acá siempre hay opciones: menú o paso de botones).
  // Antes de rendirse: si por palabras clave el mensaje toca un tema del FAQ («los valores para acceder»), se responde ese tema
  // en lugar de un «Te entiendo» sin contenido ni un reintento.
  if (a.keywordTopic) return { event: { kind: "topic", topic: a.keywordTopic } };
  const puente = r.puente ?? COPY.interprete.puenteFijo;
  if (a.isNew) {
    const w = welcomeOutcome(a.channel);
    return { outcome: { ...w, out: [{ body: puente }, ...w.out] } };
  }
  const o = retry(a.prev, a.channel);
  if (o.handoff || o.session.state === "ofrecer_humano" || o.session.state === "otra_consulta") return { outcome: o };
  return { outcome: { ...o, out: [{ body: puente }, ...(await a.renderCurrent())] } };
}

/** Línea final «Etiqueta: https://…» que `temaMessage` pega al cuerpo cuando el tema tiene enlace. */
const LINK_TAIL = /\n\n[^\n]*: https?:\/\/\S+$/;

/** Respuesta conversacional + (si el mensaje fijo la traía) su línea de enlace, que nunca se pierde. */
export function respuestaConEnlace(fixedBody: string, respuesta: string): string {
  const link = LINK_TAIL.exec(fixedBody)?.[0] ?? "";
  return `${respuesta}${link}`;
}

/**
 * Tema en modo conversacional: UN solo mensaje con el cuerpo reemplazado por `respuesta` y los botones/lista/enlace
 * del mensaje fijo. `null` si el resultado no es exactamente un mensaje o si ese mensaje no tiene botones ni lista
 * (forma que no sabemos reestructurar): el runner conserva entonces el comportamiento de siempre.
 */
export function mergeTemaRespuesta(out: OutMessage[], respuesta: string): OutMessage[] | null {
  if (out.length !== 1) return null; // forma que no sabemos reestructurar: queda lo de siempre
  const last = out[0];
  if (!last || !(last.buttons?.length || last.list?.rows.length)) return null;
  return [{ ...last, body: respuestaConEnlace(last.body, respuesta) }];
}
