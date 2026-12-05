import type { Branding } from "./branding";
import { brandAssetUrl, metaName } from "./metadata";

/** Lo mínimo de la marca que necesita la UI de cliente (serializable por props o contexto). */
export type BrandIdentity = { name: string; markUrl: string | null; wordmarkUrl: string | null };

/** Nombre limpio (sin caracteres de control ni bidi) y logos validados contra el bucket de marca de ESTA ONG. */
export function brandIdentity(brand: Branding): BrandIdentity {
  return {
    name: metaName(brand),
    markUrl: brandAssetUrl(brand.tenantId, "mark", brand.logoMarkUrl),
    wordmarkUrl: brandAssetUrl(brand.tenantId, "wordmark", brand.logoWordmarkUrl),
  };
}
