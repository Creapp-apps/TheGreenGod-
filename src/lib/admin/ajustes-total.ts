export type AjustesPending = { docs: number; brand: number; total: number };

/** Une los indicadores de las secciones de Ajustes. El badge del menú principal es `total`. */
export function sumAjustesPending(docs: number, brand: number): AjustesPending {
  return { docs, brand, total: docs + brand };
}
