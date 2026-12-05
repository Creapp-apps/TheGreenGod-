/**
 * Única forma admitida de armar `keyParts` (unstable_cache) o etiquetas (cacheTag) de algo que depende de una ONG.
 * El primer componente es siempre el id de la ONG, así dos ONG nunca comparten una entrada (spec §6.5).
 * Módulo sin dependencias: se puede importar desde cualquier lado.
 */
export function tenantCacheKey(tenantId: string, ...parts: string[]): string[] {
  if (typeof tenantId !== "string" || tenantId.trim() === "") {
    throw new Error("tenantCacheKey: falta el id de la ONG");
  }
  return ["tenant", tenantId, ...parts];
}
