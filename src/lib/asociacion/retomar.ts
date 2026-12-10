// «Retomar trámite»: tras atender a mano a quien estaba cargando su asociación, el bot sigue desde el primer dato que falta
// en el borrador (los ya cargados no se vuelven a pedir). El paso se reconstruye del borrador: al derivar, el estado pasa
// a `handoff` y el paso en que estaba no se guarda.
import { COPY } from "@/lib/bot/copy";
import { asocStepsFor, nodeMessage, type AsocStep } from "@/lib/bot/flow";
import type { BotStateId } from "@/lib/bot/flow.types";
import { buildResumen } from "@/lib/bot/flows/asociacion";
import type { OutMessage } from "@/lib/bot/out-message";

type Draft = Record<string, string | undefined>;

const filled = (v: string | undefined) => typeof v === "string" && v.trim() !== "";

/** El nombre completo se guarda en dos campos; el resto de los pasos, en uno. */
const stepDone = (step: AsocStep, draft: Draft): boolean =>
  step.state === "a_nombre" ? filled(draft.nombre) && filled(draft.apellido) : filled(draft[step.field]);

/** Primer paso con datos faltantes; si no falta ninguno, el resumen. */
export function resumeStep(draft: Draft, channel: string): BotStateId {
  return asocStepsFor(channel).find((st) => !stepDone(st, draft))?.state ?? "a_resumen";
}

/** Hay algo cargado que retomar. */
export const hasDraftData = (draft: Draft | null | undefined): boolean => !!draft && Object.values(draft).some(filled);

export type Resume = { state: BotStateId; messages: OutMessage[]; session: string };

/** Sesión del bot y mensajes para retomar: «Bueno, retomando…» + la pregunta pendiente (o el resumen si ya está todo). */
export function buildResume(draft: Draft, channel: string, nowIso: string): Resume {
  const state = resumeStep(draft, channel);
  const messages: OutMessage[] =
    state === "a_resumen"
      ? [{ body: COPY.asoc.retomando }, buildResumen(draft as Record<string, string>, channel)]
      : [{ body: `${COPY.asoc.retomando}\n\n${nodeMessage(state, channel).body}` }];
  // Misma forma que guarda el runner (toStored): el consentimiento ya se dio para llegar a cargar datos.
  const session = JSON.stringify({ state, retries: 0, consent: true, answers: { flujo: "asociacion" }, touchedAt: nowIso });
  return { state, messages, session };
}
