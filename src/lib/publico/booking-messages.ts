export const BOOKING_SUCCESS =
  "Reservaste tu consulta. Te vamos a contactar para confirmar y coordinar el pago.";

import { tooManyMessage } from "./wait";

const BOOKING_ERRORS: Record<string, string> = {
  datos_invalidos: "Revisá los datos ingresados e intentá de nuevo.",
  codigo_invalido: "Revisá tu código de vinculación.",
  demasiados_intentos: "Hiciste muchos intentos seguidos. Probá de nuevo más tarde.",
  ya_es_socio: "Ya te encontrás con una membresía activa en la ONG. Comunicate con nuestro equipo para cualquier consulta que tengas.",
  limite_turnos:
    "Ya tenés reservas pendientes con estos datos. Esperá a que te contactemos para reservar otra.",
  ficha_requerida: "Falta completar tu historia clínica. Volvé al paso anterior y completala para reservar.",
  comprobante_requerido: "Falta el comprobante de pago. Volvé al paso anterior y adjuntalo para reservar.",
  slot_ocupado:
    "Ese horario se acaba de ocupar. Actualizamos la lista: elegí otro horario.",
  error: "Algo salió mal al reservar. Intentá de nuevo en unos minutos.",
};

/** Traduce el código de error de publicBookAppointment a un mensaje es-AR. */
export function bookingErrorMessage(code?: string, retryAfter?: number): string {
  if (code === "demasiados_intentos") return tooManyMessage("Hiciste muchos intentos seguidos.", retryAfter);
  return code && Object.hasOwn(BOOKING_ERRORS, code) ? BOOKING_ERRORS[code] : BOOKING_ERRORS.error;
}
