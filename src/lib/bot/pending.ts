import { COPY } from "./copy";
import { normalize } from "./nlu";
import type { OutMessage } from "./out-message";
import type { BotSession } from "./state-machine";

export const PENDING_YES = "pend_si";
export const PENDING_NO = "pend_no";
/** La candidata «¿quisiste decir…?» vence a los 10 minutos. */
export const PENDING_TTL_MS = 600_000;

const YES_TEXTS = new Set(["si", "sii", "dale", "ok", "1"]);
const NO_TEXTS = new Set(["no", "2"]);

/** Mensaje de confirmación con los botones sí/no. */
export function confirmMessage(label: string, body?: string): OutMessage {
  return {
    body: body ?? COPY.interprete.confirmar(label),
    buttons: [
      { id: PENDING_YES, title: COPY.interprete.si },
      { id: PENDING_NO, title: COPY.interprete.no },
    ],
  };
}

/** Hay candidata pero está vencida (o su fecha no se puede leer). */
export function isStalePending(session: BotSession, now: Date): boolean {
  const p = session.pending;
  if (!p) return false;
  const t = Date.parse(p.at);
  return Number.isNaN(t) || now.getTime() - t > PENDING_TTL_MS;
}

/** Interpreta la respuesta a la candidata; ante cualquier duda (otro estado, vencida, otro texto) se ignora. */
export function resolvePending(
  session: BotSession,
  input: { optionId?: string | null; text?: string | null },
  now: Date,
): { kind: "confirmed"; optionId: string } | { kind: "declined" } | { kind: "ignore" } {
  const p = session.pending;
  if (!p || p.state !== session.state || isStalePending(session, now)) return { kind: "ignore" };
  const t = input.text ? normalize(input.text) : "";
  if (input.optionId === PENDING_YES || YES_TEXTS.has(t)) return { kind: "confirmed", optionId: p.optionId };
  if (input.optionId === PENDING_NO || NO_TEXTS.has(t)) return { kind: "declined" };
  return { kind: "ignore" };
}
