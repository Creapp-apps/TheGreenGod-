import "server-only";
import { requestTenantDb, rethrowTenantDenial } from "@/lib/tenant/request-db";
import type { Strain } from "./strain";

const COLS =
  "id,slug,name,type,description,lineage,thc_pct,thc_pct_max,cbd_pct,cbd_pct_max,terpenes,effects,uses,flavors,image_url,images,profile,published,unavailable,sort_order";

// Genéticas publicadas para el catálogo público. Ante cualquier falla (p. ej. la tabla todavía
// no existe) devuelve lista vacía y el sitio muestra el estado "próximamente".
export async function getPublishedStrains(): Promise<Strain[]> {
  // Sin ONG resuelta lanza: no se degrada a "próximamente" ni se muestran datos de otra ONG.
  const db = await requestTenantDb();
  try {
    const { data, error } = await db
      .from("strains")
      .select(COLS)
      .eq("published", true)
      .order("sort_order")
      .order("name");
    if (error) throw error;
    return (data ?? []) as Strain[];
  } catch (e) {
    rethrowTenantDenial(e);
    console.error("[catalogo] getPublishedStrains falló", e);
    return [];
  }
}
