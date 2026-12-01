import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Strain } from "./strain";

const COLS =
  "id,slug,name,type,description,lineage,thc_pct,cbd_pct,terpenes,effects,uses,flavors,image_url,published,sort_order";

// Genéticas publicadas para el catálogo público. Ante cualquier falla (p. ej. la tabla todavía
// no existe) devuelve lista vacía y el sitio muestra el estado "próximamente".
export async function getPublishedStrains(): Promise<Strain[]> {
  try {
    const { data, error } = await createAdminClient()
      .from("strains")
      .select(COLS)
      .eq("published", true)
      .order("sort_order")
      .order("name");
    if (error) throw error;
    return (data ?? []) as Strain[];
  } catch (e) {
    console.error("[catalogo] getPublishedStrains falló", e);
    return [];
  }
}
