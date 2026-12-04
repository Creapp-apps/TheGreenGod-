// Alias de login: el email real vive en otra tabla; auth.users guarda un alias estable por ONG.
// Formato: u_<uuid>@t-<12hex>.id.miong.invalid (TLD `.invalid` reservado, nunca resuelve ni recibe mails).
// La etiqueta de dominio lleva guion (`t-`) y no guion bajo, que no es válido en nombres de host.
const ALIAS_SUFFIX = ".id.miong.invalid";
const ALIAS = /^u_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@t-[0-9a-f]{12}\.id\.miong\.invalid$/i;

/** Primeros 12 hex del uuid de la ONG, sin guiones. */
export function tenantShort(tenantId: string): string {
  return tenantId.replace(/-/g, "").slice(0, 12).toLowerCase();
}

/** Alias de auth para un usuario de una ONG: `u_<authUuid>@t-<short>.id.miong.invalid`. */
export function buildAlias(tenantId: string, authUuid: string): string {
  return `u_${authUuid}@t-${tenantShort(tenantId)}${ALIAS_SUFFIX}`;
}

/** ¿El email es un alias generado por buildAlias? */
export function isAlias(email: string): boolean {
  return ALIAS.test(email);
}
