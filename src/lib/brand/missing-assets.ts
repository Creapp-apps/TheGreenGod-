export const TOTAL_BRAND_ASSETS = 4;

/** Cuántos de los 4 elementos de marca (isotipo, logo con nombre, ícono de pestaña, imagen para compartir) faltan. */
export function countMissingBrandAssets(logos: { mark: string | null; wordmark: string | null; favicon: string | null; og: string | null }): number {
  return [logos.mark, logos.wordmark, logos.favicon, logos.og].filter((v) => !v).length;
}
