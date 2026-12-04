/**
 * Criterio único para comparar la ONG del JWT con la ONG del pedido. Lo usan el proxy (supabase/session.ts)
 * y el servidor (auth/roles.ts), así los dos deciden igual. Sin `server-only`: el proxy también lo importa.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ONG de `app_metadata.tenant_id` en minúsculas, o null si falta o no es un uuid. */
export function jwtTenantId(appMetadata: unknown): string | null {
  const t = (appMetadata as { tenant_id?: unknown } | null | undefined)?.tenant_id;
  return typeof t === "string" && UUID.test(t) ? t.toLowerCase() : null;
}

/** ¿Son la misma ONG? Compara en minúsculas. Si alguna falta, no. */
export function sameTenant(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}
