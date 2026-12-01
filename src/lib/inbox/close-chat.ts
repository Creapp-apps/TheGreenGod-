import { freshSession } from "@/lib/bot/state-machine";

export type ClosedConversationPatch = {
  handled_by: "bot";
  bot_active: true;
  assigned_to: null;
  bot_state: string;
  bot_waiting_since: null;
  bot_nudged_at: null;
};

/**
 * "Cerrar chat": termina la atención humana y devuelve la conversación al bot.
 * La sesión queda cerrada (`fin`) con la misma forma que escribe el cron de inactividad,
 * así el próximo mensaje del paciente recibe la bienvenida.
 */
export function closedConversationPatch(nowIso: string): ClosedConversationPatch {
  return {
    handled_by: "bot",
    bot_active: true,
    assigned_to: null,
    bot_state: JSON.stringify({ ...freshSession(), state: "fin", touchedAt: nowIso }),
    bot_waiting_since: null,
    bot_nudged_at: null,
  };
}

/** Qué queda seleccionado al quitar `removedId`: el siguiente, si no el anterior, si no nada. */
export function nextAfterRemoval(ids: readonly string[], removedId: string): string | null {
  const i = ids.indexOf(removedId);
  if (i === -1) return ids[0] ?? null;
  return ids[i + 1] ?? ids[i - 1] ?? null;
}
