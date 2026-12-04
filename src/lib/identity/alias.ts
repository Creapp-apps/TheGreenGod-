// Alias de login: el email real vive en otra tabla; auth.users guarda un alias estable por ONG.
// Formato: u_<uuid>@t-<12hex>.id.miong.invalid (TLD `.invalid` reservado, nunca resuelve ni recibe mails).
// El <uuid> es aleatorio e independiente del id de Auth (createTenantUser, create-admin y el backfill de 0035 usan
// uno nuevo): conocer el id de un usuario no permite deducir su alias.
// La etiqueta de dominio lleva guion (`t-`) y no guion bajo, que no es válido en nombres de host.
const ALIAS_SUFFIX = ".id.miong.invalid";
const ALIAS = /^u_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@t-[0-9a-f]{12}\.id\.miong\.invalid$/i;

/** Primeros 12 hex del uuid de la ONG, sin guiones. */
export function tenantShort(tenantId: string): string {
  return tenantId.replace(/-/g, "").slice(0, 12).toLowerCase();
}

/** Alias de auth para un usuario de una ONG: `u_<uuid>@t-<short>.id.miong.invalid`. Pasar un uuid aleatorio. */
export function buildAlias(tenantId: string, uuid: string): string {
  return `u_${uuid}@t-${tenantShort(tenantId)}${ALIAS_SUFFIX}`;
}

/** ¿El email es un alias generado por buildAlias? */
export function isAlias(email: string): boolean {
  return ALIAS.test(email);
}
