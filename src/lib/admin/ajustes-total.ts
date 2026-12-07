export type AjustesPending = {
  docs: number;
  brand: number;
  bot: number;
  incorporacion: number;
  legal: number;
  contacto: number;
  total: number;
};

/** Une los indicadores de las secciones de Ajustes. El badge del menú principal es `total`. */
export function sumAjustesPending(
  docs: number,
  brand: number,
  extra: { bot?: number; incorporacion?: number; legal?: number; contacto?: number } = {},
): AjustesPending {
  const { bot = 0, incorporacion = 0, legal = 0, contacto = 0 } = extra;
  return { docs, brand, bot, incorporacion, legal, contacto, total: docs + brand + bot + incorporacion + legal + contacto };
}
