export type AjustesPending = {
  docs: number;
  brand: number;
  bot: number;
  incorporacion: number;
  legal: number;
  contacto: number;
  planes: number;
  total: number;
};

/** Une los indicadores de las secciones de Ajustes. El badge del menú principal es `total`. */
export function sumAjustesPending(
  docs: number,
  brand: number,
  extra: { bot?: number; incorporacion?: number; legal?: number; contacto?: number; planes?: number } = {},
): AjustesPending {
  const { bot = 0, incorporacion = 0, legal = 0, contacto = 0, planes = 0 } = extra;
  return { docs, brand, bot, incorporacion, legal, contacto, planes, total: docs + brand + bot + incorporacion + legal + contacto + planes };
}
