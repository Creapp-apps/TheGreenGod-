// ONG n.º 1 (la primera ONG, slug the-green-god). Mismo valor en todo el código y el SQL (migraciones 0026+).
// En la Fase 1 el servidor usa esta ONG; la Fase 3 la reemplaza por la ONG resuelta en cada request.
export const DEFAULT_TENANT_ID = "00000000-0000-4000-8000-000000000001";
export const DEFAULT_TENANT_SLUG = "the-green-god";
// Hasta F5: integraciones por ONG. Las credenciales de Meta (WhatsApp/Instagram) viven en variables de entorno
// y pertenecen a esta ONG; el webhook de Meta y los crons no tienen Host ni sesión, así que quedan atados a ella.
export const LEGACY_INTEGRATION_TENANT_ID = DEFAULT_TENANT_ID;
// Tenant técnico `_platform` (migración 0035): ahí viven los superadmins. No es una ONG ni tiene datos de ONG.
export const PLATFORM_TENANT_ID = "00000000-0000-4000-8000-0000000000ff";
// Slug y nombre con los que el proxy firma el host de plataforma (getTenant los devuelve tal cual).
export const PLATFORM_TENANT_SLUG = "_platform";
export const PLATFORM_TENANT_NAME = "MiONG";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Cada segmento: solo letras, números, punto, guion y guion bajo (sin `%`, espacios ni barras invertidas),
// y nunca `.` ni `..`. Así `%2e%2e` y similares no pasan.
const SEGMENT = /^[A-Za-z0-9._-]+$/;
const validSegments = (path: string) => path.split("/").every((s) => SEGMENT.test(s) && s !== "." && s !== "..");

/**
 * Ruta de storage dentro de la carpeta de la ONG: `<tenantId>/<path>` (las políticas de storage.objects
 * exigen que el primer segmento sea la ONG del token, migración 0031). No duplica el prefijo si ya está.
 * Lanza si el tenant no es un uuid o la ruta es vacía, empieza/termina con `/`, tiene segmentos vacíos,
 * `.`, `..` o caracteres fuera de [A-Za-z0-9._-] (por ejemplo `%`, espacios o `\`).
 */
export function tenantPath(tenantId: string, path: string): string {
  if (!UUID.test(tenantId)) throw new Error("tenantPath: tenant inválido");
  if (!validSegments(path)) throw new Error("tenantPath: ruta inválida");
  if (path.startsWith(`${tenantId}/`)) return path;
  return `${tenantId}/${path}`;
}

/**
 * ¿La ruta guardada está dentro de la carpeta de la ONG? Se usa antes de firmar o borrar con service_role
 * una ruta que viene de la base: service_role saltea las políticas de storage.
 */
export function isTenantPath(tenantId: string, path: string): boolean {
  return UUID.test(tenantId) && path.startsWith(`${tenantId}/`) && path.length > tenantId.length + 1 && validSegments(path);
}

/** Igual que isTenantPath, pero lanza si la ruta no es de la ONG. Devuelve la ruta. */
export function assertTenantPath(tenantId: string, path: string): string {
  if (!isTenantPath(tenantId, path)) throw new Error("assertTenantPath: la ruta no es de la ONG");
  return path;
}
