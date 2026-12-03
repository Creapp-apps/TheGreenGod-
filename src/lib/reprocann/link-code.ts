// Código de vinculación REPROCANN. El formato real no está confirmado: el patrón es laxo a propósito
// y se ajusta solo acá cuando se conozca (lo usan el formulario y el servidor).
export const LINK_CODE_MIN = 6;
export const LINK_CODE_MAX = 20;

export function normalizeLinkCode(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

/** Espera el valor ya normalizado. */
export function isValidLinkCode(code: string): boolean {
  return code.length >= LINK_CODE_MIN && code.length <= LINK_CODE_MAX && /^[A-Z0-9-]+$/.test(code);
}
