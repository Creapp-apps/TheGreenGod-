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

/**
 * Aviso "Cerraste el chat…": aparece al instante al cerrar (aunque las props todavía digan
 * "humano") y se va si lo asignan/toman o si, después de haber visto al bot atendiendo
 * (`sawBotOn`, tras el refresh), el chat vuelve a manos de una persona.
 */
export function closedNoticeVisible(s: {
  closed: boolean;
  botOn: boolean;
  assignedTo: string;
  sawBotOn: boolean;
}): boolean {
  return s.closed && !s.assignedTo && !(s.sawBotOn && !s.botOn);
}
