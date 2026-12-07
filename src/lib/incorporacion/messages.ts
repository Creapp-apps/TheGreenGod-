// Mensajes del tablero de incorporación. Los códigos salen de canMove y de moveCard (src/app/admin/incorporacion/actions.ts).

const MESSAGES: Record<string, string> = {
  salto_invalido: "Ese movimiento no está permitido: avanzá de a un paso.",
  retroceso_con_pago: "Ya se cobró el alta: no se puede volver atrás.",
  paso_cerrado: "Esa incorporación ya está cerrada.",
  plan_sin_configurar: "Cargá el alta y la expensa en Ajustes → Incorporación de socios antes de seguir.",
  cambio_concurrente: "Alguien más movió esta tarjeta. Actualizamos el tablero.",
  no_encontrada: "No encontramos esa tarjeta. Actualizamos el tablero.",
};

const GENERIC = "No pudimos mover la tarjeta. Probá de nuevo.";

export function moveErrorMessage(code: string | undefined): string {
  if (!code) return GENERIC;
  if (MESSAGES[code]) return MESSAGES[code];
  // un texto ya escrito para la persona (p. ej. el del RPC de Finanzas) se muestra tal cual
  return /\s/.test(code) ? code : GENERIC;
}
