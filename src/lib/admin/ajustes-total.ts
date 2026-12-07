export type AjustesPending = { docs: number; brand: number; bot: number; incorporacion: number; total: number };

/** Une los indicadores de las secciones de Ajustes. El badge del menú principal es `total`. */
export function sumAjustesPending(docs: number, brand: number, bot = 0, incorporacion = 0): AjustesPending {
  return { docs, brand, bot, incorporacion, total: docs + brand + bot + incorporacion };
}
