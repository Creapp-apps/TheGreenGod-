// Teléfono celular argentino en formato internacional: +54 9 + código de área (sin 0) + número (sin 15).
// Área + número suman siempre 10 dígitos.
export const AR_MOBILE_PREFIX = "+549";

export const digitsOnly = (s: string): string => s.replace(/\D/g, "");

/** Arma el valor guardado. Descarta el 0 inicial del área. Devuelve "" si falta área o número. */
export function buildArPhone(area: string, number: string): string {
  const a = digitsOnly(area).replace(/^0+/, "");
  const n = digitsOnly(number);
  if (!a || !n) return "";
  return `${AR_MOBILE_PREFIX}${a}${n}`;
}

export function isValidArPhone(v: string): boolean {
  return /^\+549\d{10}$/.test(v);
}
