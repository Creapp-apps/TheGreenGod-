import { getBrandingForTenant } from "@/lib/brand/branding";
import { countMissingBrandAssets } from "@/lib/brand/missing-assets";
import { sumAjustesPending, type AjustesPending } from "./ajustes-total";
import { countMissingOrgDocs } from "@/lib/org/documents-status";

/** Pendientes de Ajustes de la ONG: documentos faltantes + elementos de marca faltantes. Única fuente del menú y del sub-menú. */
export async function getAjustesPending(db: unknown, tenantId: string, isAdmin: boolean): Promise<AjustesPending> {
  if (!isAdmin) return sumAjustesPending(0, 0);
  const docs = await countMissingOrgDocs(db, true);
  let brand = 0;
  try {
    const b = await getBrandingForTenant(tenantId);
    brand = countMissingBrandAssets({ mark: b.logoMarkUrl, wordmark: b.logoWordmarkUrl, favicon: b.faviconUrl, og: b.ogImageUrl });
  } catch {
    brand = 0;
  }
  return sumAjustesPending(docs, brand);
}
