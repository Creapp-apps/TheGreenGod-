import "server-only";
import { getOngTenant } from "./current";

export type RequestTenant = { id: string; slug: string; name: string };

/**
 * ONG de la request. Misma firma que en la Fase 2, pero ya no es TGG fija ni lee la base:
 * devuelve la ONG del Host según el header firmado por el proxy (getOngTenant). Lanza
 * TenantResolutionError si no hay firma válida o si el host es el de plataforma; nunca cae a TGG.
 * El proxy ya resolvió que la ONG está activa (resolveHost solo devuelve ONG `active`).
 */
export async function resolveRequestTenant(): Promise<RequestTenant> {
  const { id, slug, name } = await getOngTenant();
  return { id, slug, name };
}
