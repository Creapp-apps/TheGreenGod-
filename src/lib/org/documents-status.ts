import type { SupabaseClient } from "@supabase/supabase-js";
import { REPROCANN_PREF_KEY, missingDocs, parseReprocannStatus, requiredDocKeys, type ReprocannStatus } from "./documents";

/** Estado guardado del REPROCANN. Ante cualquier error, "tengo" (el caso por defecto). */
export async function readReprocannStatus(db: unknown): Promise<ReprocannStatus> {
  try {
    const { data } = await (db as SupabaseClient).from("business_settings").select("value").eq("key", REPROCANN_PREF_KEY).maybeSingle();
    return parseReprocannStatus((data as { value?: unknown } | null)?.value);
  } catch {
    return "tengo";
  }
}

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
      return error.code === "42P01" || error.code === "PGRST205" ? TOTAL_ORG_DOCS : 0;
    }
    return missingDocs(((data ?? []) as { doc_key: string }[]).map((r) => r.doc_key), await readReprocannStatus(db)).length;
  } catch {
    return 0;
  }
}

/** Cuántos documentos son obligatorios (siempre dos: el estatuto y la inscripción o el amparo). */
export const TOTAL_ORG_DOCS = requiredDocKeys().length;
