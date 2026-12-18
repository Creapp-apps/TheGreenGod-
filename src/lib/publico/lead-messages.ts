export const LEAD_SUCCESS = "¡Listo! Te vamos a contactar a la brevedad.";

import { tooManyMessage } from "./wait";

const LEAD_ERRORS: Record<string, string> = {
  datos_invalidos: "Revisá los datos ingresados e intentá de nuevo.",
  demasiados_intentos: "Hiciste muchos intentos seguidos. Probá de nuevo más tarde.",
  documento_no_disponible:
    "No pudimos preparar la declaración jurada en este momento. Intentá de nuevo más tarde o escribinos por WhatsApp.",
  solicitud_pendiente: "Falta firmar la solicitud de membresía. Volvé al paso de documentos para firmarla.",
  error: "Algo salió mal al enviar tus datos. Intentá de nuevo en unos minutos.",
};

/** Traduce el código de error de submitLead a un mensaje es-AR. */
export function leadErrorMessage(code?: string, retryAfter?: number): string {
  if (code === "demasiados_intentos") return tooManyMessage("Hiciste muchos intentos seguidos.", retryAfter);
  return code && Object.hasOwn(LEAD_ERRORS, code) ? LEAD_ERRORS[code] : LEAD_ERRORS.error;
}
