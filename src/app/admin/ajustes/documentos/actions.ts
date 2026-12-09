"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission } from "@/lib/auth/roles";
import { createServerClient } from "@/lib/supabase/server";
import { DOC_LIMITS, ORG_DOC_KEYS, REPROCANN_PREF_KEY, safeFileName, type ReprocannStatus } from "@/lib/org/documents";
import { readReprocannStatus } from "@/lib/org/documents-status";
import { getTenantDb } from "@/lib/tenant/db";
import { isTenantPath } from "@/lib/tenant/constants";
import { getTenantStorage } from "@/lib/tenant/storage";
import { QuotaError, QUOTA_MESSAGES } from "@/lib/usage/quotas";

const BUCKET = "org-documents";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Result = { ok: boolean; error?: string };

// Tabla sin tipos generados todavía: cliente sin tipos. Solo admin (y RLS lo exige igual). El rol se valida acá,
// ANTES de cualquier acceso a Storage (la política de storage de tenant_service no mira el rol de la app).
async function db(): Promise<{ supabase: SupabaseClient; userId: string; tenantId: string }> {
  const me = await requirePermission("ajustes");
  return { supabase: (await createServerClient()) as unknown as SupabaseClient, userId: me.id, tenantId: me.tenantId };
}

export type OrgDocFile = { id: string; doc_key: string; file_name: string; mime: string; size_bytes: number; uploaded_at: string };

export async function listOrgDocuments(): Promise<OrgDocFile[]> {
  const { supabase } = await db();
  const { data, error } = await supabase
    .from("org_documents")
    .select("id,doc_key,file_name,mime,size_bytes,uploaded_at")
    .order("uploaded_at", { ascending: false });
  if (error) console.error("[documentos] listOrgDocuments falló");
  return (data ?? []) as OrgDocFile[];
}

export async function getReprocannStatus(): Promise<ReprocannStatus> {
  const { supabase } = await db();
  return readReprocannStatus(supabase);
}

/** «TENGO / NO TENGO» la inscripción en el REPROCANN: con NO TENGO se exige el recurso de amparo. */
export async function setReprocannStatus(status: ReprocannStatus): Promise<Result> {
  const { tenantId } = await db();
  if (status !== "tengo" && status !== "no_tengo") return { ok: false, error: "Valor inválido." };
  // business_settings no admite escritura de usuarios: va por getTenantDb con la ONG de la sesión (como saveOrgSettings).
  const { error } = await getTenantDb(tenantId)
    .from("business_settings")
    .upsert({ tenant_id: tenantId, key: REPROCANN_PREF_KEY, value: status, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,key" });
  if (error) {
    console.error("[documentos] setReprocannStatus falló");
    return { ok: false, error: "No se pudo guardar." };
  }
  revalidatePath("/admin/ajustes/documentos");
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** FormData: doc_key, file (PDF/JPG/PNG/WebP, hasta 10 MB). Hasta 6 archivos por documento. */
export async function uploadOrgDocument(form: FormData): Promise<Result> {
  const { supabase, userId, tenantId } = await db();
  const key = String(form.get("doc_key") ?? "");
  const file = form.get("file");
  if (!ORG_DOC_KEYS.has(key)) return { ok: false, error: "Documento desconocido." };
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Elegí un archivo." };
  const ext = DOC_LIMITS.types[file.type];
  if (!ext) return { ok: false, error: "El archivo debe ser PDF, JPG, PNG o WebP." };
  if (file.size > DOC_LIMITS.maxBytes) return { ok: false, error: "El archivo pesa más de 10 MB." };

  const { count } = await supabase.from("org_documents").select("id", { count: "exact", head: true }).eq("doc_key", key);
  if ((count ?? 0) >= DOC_LIMITS.maxFilesPerDoc) return { ok: false, error: `Ya hay ${DOC_LIMITS.maxFilesPerDoc} archivos en este documento. Eliminá alguno para subir otro.` };

  // Carpeta de la ONG (migración 0031); file_path guarda la ruta completa.
  const storage = getTenantStorage(tenantId);
  let path: string;
  try {
    path = await storage.upload(BUCKET, `${key}/${crypto.randomUUID()}.${ext}`, file, { contentType: file.type, upsert: false });
  } catch (e) {
    if (e instanceof QuotaError) return { ok: false, error: QUOTA_MESSAGES[e.code] };
    console.error("[documentos] subida falló");
    return { ok: false, error: "No se pudo subir el archivo." };
  }

  const { error } = await supabase.from("org_documents").insert({
    doc_key: key,
    file_path: path,
    file_name: safeFileName(file.name),
    mime: file.type,
    size_bytes: file.size,
    uploaded_by: userId,
  });
  if (error) {
    console.error("[documentos] insert falló", error.code);
    await storage.remove(BUCKET, [path]).catch(() => {});
    return { ok: false, error: "No se pudo guardar el documento." };
  }
  revalidatePath("/admin/ajustes/documentos");
  revalidatePath("/admin", "layout");
  return { ok: true };
}

export async function deleteOrgDocument(id: string): Promise<Result> {
  const { supabase, tenantId } = await db();
  if (!UUID.test(id)) return { ok: false, error: "Archivo inválido." };
  const { data: row } = await supabase.from("org_documents").select("file_path").eq("id", id).maybeSingle();
  const path = (row as { file_path: string } | null)?.file_path;
  if (!path) return { ok: false, error: "No se encontró el archivo." };
  // Una ruta guardada que no es de la carpeta de la ONG no se borra (ni el registro ni el archivo).
  if (!isTenantPath(tenantId, path)) return { ok: false, error: "No se encontró el archivo." };
  const storage = getTenantStorage(tenantId);

  const { error } = await supabase.from("org_documents").delete().eq("id", id);
  if (error) {
    console.error("[documentos] delete falló", error.code);
    return { ok: false, error: "No se pudo eliminar." };
  }
  // El registro ya no existe; si falla el borrado del archivo solo queda un objeto huérfano.
  // getTenantStorage rechaza (lanza) una ruta fuera de la carpeta de la ONG: nada se borra.
  await storage.remove(BUCKET, [path]).catch((e) => console.error("[documentos] borrar archivo falló", e instanceof Error ? e.message : e));
  revalidatePath("/admin/ajustes/documentos");
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** URL firmada (5 minutos) para abrir un documento. Solo admin; el bucket es privado. */
export async function getOrgDocumentUrl(id: string): Promise<{ ok: boolean; url?: string; error?: string }> {
  const { supabase, tenantId } = await db();
  if (!UUID.test(id)) return { ok: false, error: "Archivo inválido." };
  const { data: row } = await supabase.from("org_documents").select("file_path").eq("id", id).maybeSingle();
  const path = (row as { file_path: string } | null)?.file_path;
  if (!path) return { ok: false, error: "No se encontró el archivo." };
  try {
    // getTenantStorage lanza si la ruta no es de la carpeta de la ONG.
    return { ok: true, url: await getTenantStorage(tenantId).signedUrl(BUCKET, path, 300) };
  } catch {
    return { ok: false, error: "No se pudo abrir el archivo." };
  }
}
