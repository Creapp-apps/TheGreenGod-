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

/** Rutas que genera prepareOrgDocumentUpload: <ONG>/<doc>/<uuid>.<ext>. Es lo único que confirmOrgDocumentUpload acepta. */
const docPath = (tenantId: string, key: string, ext: string) => new RegExp(`^${tenantId}/${key}/[0-9a-f-]{36}\\.${ext}$`);

/**
 * Paso 1 de la subida: valida y devuelve un permiso de subida directa a Storage. El archivo NO pasa por la función:
 * Vercel corta con 413 los pedidos de más de ~4,5 MB. Hasta 6 archivos por documento, PDF/JPG/PNG/WebP, hasta 10 MB.
 */
export async function prepareOrgDocumentUpload(input: { doc_key: string; mime: string; size: number }): Promise<{ ok: true; path: string; token: string } | { ok: false; error: string }> {
  const { supabase, tenantId } = await db();
  const key = String(input?.doc_key ?? "");
  const ext = DOC_LIMITS.types[String(input?.mime ?? "")];
  const size = Number(input?.size);
  if (!ORG_DOC_KEYS.has(key)) return { ok: false, error: "Documento desconocido." };
  if (!ext) return { ok: false, error: "El archivo debe ser PDF, JPG, PNG o WebP." };
  if (!Number.isFinite(size) || size <= 0) return { ok: false, error: "Elegí un archivo." };
  if (size > DOC_LIMITS.maxBytes) return { ok: false, error: "El archivo pesa más de 10 MB." };

  const { count } = await supabase.from("org_documents").select("id", { count: "exact", head: true }).eq("doc_key", key);
  if ((count ?? 0) >= DOC_LIMITS.maxFilesPerDoc) return { ok: false, error: `Ya hay ${DOC_LIMITS.maxFilesPerDoc} archivos en este documento. Eliminá alguno para subir otro.` };

  try {
    const up = await getTenantStorage(tenantId).createUploadUrl(BUCKET, `${key}/${crypto.randomUUID()}.${ext}`, size);
    return { ok: true, ...up };
  } catch (e) {
    if (e instanceof QuotaError) return { ok: false, error: QUOTA_MESSAGES[e.code] };
    console.error("[documentos] permiso de subida falló");
    return { ok: false, error: "No se pudo subir el archivo." };
  }
}

/** Paso 2: el navegador ya subió el archivo; se verifica que exista, su tamaño real, y se registra. */
export async function confirmOrgDocumentUpload(input: { doc_key: string; path: string; name: string; mime: string }): Promise<Result> {
  const { supabase, userId, tenantId } = await db();
  const key = String(input?.doc_key ?? "");
  const mime = String(input?.mime ?? "");
  const path = String(input?.path ?? "");
  const ext = DOC_LIMITS.types[mime];
  if (!ORG_DOC_KEYS.has(key) || !ext || !docPath(tenantId, key, ext).test(path)) return { ok: false, error: "Archivo inválido." };

  const storage = getTenantStorage(tenantId);
  const info = await storage.stat(BUCKET, path).catch(() => null);
  if (!info) return { ok: false, error: "No se pudo subir el archivo." };
  if (info.size <= 0 || info.size > DOC_LIMITS.maxBytes) {
    await storage.remove(BUCKET, [path]).catch(() => {});
    return { ok: false, error: "El archivo pesa más de 10 MB." };
  }
  const { count } = await supabase.from("org_documents").select("id", { count: "exact", head: true }).eq("doc_key", key);
  if ((count ?? 0) >= DOC_LIMITS.maxFilesPerDoc) {
    await storage.remove(BUCKET, [path]).catch(() => {});
    return { ok: false, error: `Ya hay ${DOC_LIMITS.maxFilesPerDoc} archivos en este documento. Eliminá alguno para subir otro.` };
  }
  const { error } = await supabase.from("org_documents").insert({
    doc_key: key,
    file_path: path,
    file_name: safeFileName(String(input?.name ?? "")),
    mime,
    size_bytes: info.size,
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
