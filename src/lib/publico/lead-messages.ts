export const LEAD_SUCCESS = "¡Listo! Te vamos a contactar a la brevedad.";

const LEAD_ERRORS: Record<string, string> = {
  datos_invalidos: "Revisá los datos ingresados e intentá de nuevo.",
  demasiados_intentos: "Hiciste muchos intentos seguidos. Probá de nuevo más tarde.",
  error: "Algo salió mal al enviar tus datos. Intentá de nuevo en unos minutos.",
};

/** Traduce el código de error de submitLead a un mensaje es-AR. */
export function leadErrorMessage(code?: string): string {
  return code && Object.hasOwn(LEAD_ERRORS, code) ? LEAD_ERRORS[code] : LEAD_ERRORS.error;
}
