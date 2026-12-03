// ONG n.º 1 (The Green God). Mismo valor en todo el código y el SQL (migraciones 0026+).
// En la Fase 1 el servidor usa esta ONG; la Fase 3 la reemplaza por la ONG resuelta en cada request.
export const DEFAULT_TENANT_ID = "00000000-0000-4000-8000-000000000001";
export const DEFAULT_TENANT_SLUG = "the-green-god";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Ruta de storage dentro de la carpeta de la ONG: `<tenantId>/<path>` (las políticas de storage.objects
 * exigen que el primer segmento sea la ONG del token, migración 0031). No duplica el prefijo si ya está.
 * Lanza si el tenant no es un uuid o la ruta es vacía, empieza/termina con `/`, tiene segmentos vacíos,
 * `.`, `..` o barras invertidas.
 */
export function tenantPath(tenantId: string, path: string): string {
  if (!UUID.test(tenantId)) throw new Error("tenantPath: tenant inválido");
  if (path.includes("\\")) throw new Error("tenantPath: ruta inválida");
  const segments = path.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) throw new Error("tenantPath: ruta inválida");
  if (segments.length > 1 && segments[0] === tenantId) return path;
  return `${tenantId}/${path}`;
}
