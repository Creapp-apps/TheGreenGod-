import type { SupabaseClient } from "@supabase/supabase-js";
import { ORG_DOCS, missingDocs } from "./documents";

/**
 * Cuántos documentos requeridos faltan. Solo para admin: a cualquier otro rol devuelve 0 (RLS le
 * devolvería la tabla vacía y parecería que falta todo). Ante un error inesperado devuelve 0.
 */
export async function countMissingOrgDocs(db: unknown, isAdmin: boolean): Promise<number> {
  if (!isAdmin) return 0;
  try {
    const { data, error } = await (db as SupabaseClient).from("org_documents").select("doc_key");
    if (error) {
      // Tabla todavía sin crear (migración pendiente): no hay nada cargado, así que la alerta corresponde.
      // Cualquier otro error (red, permisos) no alerta: una alerta falsa es peor que ninguna.
      return error.code === "42P01" || error.code === "PGRST205" ? ORG_DOCS.length : 0;
    }
    return missingDocs(((data ?? []) as { doc_key: string }[]).map((r) => r.doc_key)).length;
  } catch {
    return 0;
  }
}

export const TOTAL_ORG_DOCS = ORG_DOCS.length;
