// Código de vinculación REPROCANN: 13 caracteres entre letras y números (mismo criterio que el bot,
// `parseCodigoVinculacion`). Si el formato cambia, se ajusta solo acá.
export const LINK_CODE_LENGTH = 13;
export const LINK_CODE_MAX = LINK_CODE_LENGTH;

export function normalizeLinkCode(raw: string): string {
  return raw.replace(/[\s-]+/g, "").toUpperCase();
}

/** Espera el valor ya normalizado. */
export function isValidLinkCode(code: string): boolean {
  return /^[A-Z0-9]{13}$/.test(code);
}
