// «Retomar trámite»: tras atender a mano a quien estaba cargando su asociación, el bot sigue desde el primer dato que falta
// en el borrador (los ya cargados no se vuelven a pedir). El paso se reconstruye del borrador: al derivar, el estado pasa
// a `handoff` y el paso en que estaba no se guarda.
import { COPY } from "@/lib/bot/copy";
import { plantilla } from "@/lib/bot/datos-lista";
import { asocStepsFor, type AsocStep } from "@/lib/bot/flow";
import type { BotStateId } from "@/lib/bot/flow.types";
import { buildResumen } from "@/lib/bot/flows/asociacion";
import type { OutMessage } from "@/lib/bot/out-message";

type Draft = Record<string, string | undefined>;

const filled = (v: string | undefined) => typeof v === "string" && v.trim() !== "";

/** El nombre completo se guarda en dos campos; el resto de los pasos, en uno. */
const stepDone = (step: AsocStep, draft: Draft): boolean =>
  step.state === "a_nombre" ? filled(draft.nombre) && filled(draft.apellido) : filled(draft[step.field]);

/** Pasos que todavía no tienen dato en el borrador. */
export const pasosFaltantes = (draft: Draft, channel: string): AsocStep[] => asocStepsFor(channel).filter((st) => !stepDone(st, draft));

/** Hay algo cargado que retomar. */
export const hasDraftData = (draft: Draft | null | undefined): boolean => !!draft && Object.values(draft).some(filled);

export type Resume = { state: BotStateId; messages: OutMessage[]; session: string };

/**
 * Sesión del bot y mensajes para retomar: «Bueno, retomando…» + la lista con SOLO lo que falta en un mensaje
 * (o el resumen si ya está todo). `answers.faltan` guarda qué pasos faltan, para leer la respuesta.
 */
export function buildResume(draft: Draft, channel: string, nowIso: string): Resume {
  const faltan = pasosFaltantes(draft, channel);
  const state: BotStateId = faltan.length ? "a_datos" : "a_resumen";
  const messages: OutMessage[] = faltan.length
    ? [{ body: `${COPY.asoc.retomando}\n\n${COPY.asoc.datos.faltan}${plantilla(faltan)}` }]
    : [{ body: COPY.asoc.retomando }, buildResumen(draft as Record<string, string>, channel)];
  // Misma forma que guarda el runner (toStored): el consentimiento ya se dio para llegar a cargar datos.
  const answers: Record<string, string> = { flujo: "asociacion", ...(faltan.length ? { faltan: faltan.map((s) => s.state).join(",") } : {}) };
  const session = JSON.stringify({ state, retries: 0, consent: true, answers, touchedAt: nowIso });
  return { state, messages, session };
}
