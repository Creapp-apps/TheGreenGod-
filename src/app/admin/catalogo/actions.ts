"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerClient } from "@/lib/supabase/server";
import { slugify, strainSchema, type Strain, type StrainInput } from "@/lib/catalogo/strain";
import { DEFAULT_TENANT_ID, tenantPath } from "@/lib/tenant/constants";

const BUCKET = "strain-images";
// Carpeta de la ONG en el bucket (migración 0031). Fase 1: la ONG del servidor es The Green God.
const imagePath = (id: string) => tenantPath(DEFAULT_TENANT_ID, `${id}.webp`);
const MAX_IMAGE_BYTES = 1_500_000;
const COLS =
  "id,slug,name,type,description,lineage,thc_pct,cbd_pct,terpenes,effects,uses,flavors,image_url,published,sort_order";

type Result = { ok: boolean; error?: string; fieldErrors?: Record<string, string> };

function refresh() {
  revalidatePath("/admin/catalogo");
  revalidatePath("/catalogo");
}

export async function listStrains(): Promise<Strain[]> {
  await requirePermission("catalogo");
  const { data, error } = await (await createServerClient())
    .from("strains")
    .select(COLS)
    .order("sort_order")
    .order("name");
  if (error) console.error("[catalogo] listStrains falló", error);
  return (data ?? []) as Strain[];
}

export async function getStrain(id: string): Promise<Strain | null> {
  await requirePermission("catalogo");
  const { data } = await (await createServerClient()).from("strains").select(COLS).eq("id", id).maybeSingle();
  return (data as Strain | null) ?? null;
}

/** Crea (id null) o actualiza una genética. El slug se genera del nombre y no cambia al editar. */
export async function saveStrain(id: string | null, input: StrainInput): Promise<Result & { id?: string }> {
  await requirePermission("catalogo");
  const parsed = strainSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const k = String(issue.path[0] ?? "");
      if (k && !fieldErrors[k]) fieldErrors[k] = issue.message;
    }
    return { ok: false, error: "datos_invalidos", fieldErrors };
  }
  const db = await createServerClient();
  const v = parsed.data;

  if (id) {
    const { data, error } = await db.from("strains").update(v).eq("id", id).select("id");
    if (error) return { ok: false, error: "error_guardar" };
    if (!data?.length) return { ok: false, error: "no_encontrada" };
    refresh();
    return { ok: true, id };
  }

  const base = slugify(v.name) || "genetica";
  for (let i = 0; i < 5; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    const { data, error } = await db.from("strains").insert({ ...v, slug }).select("id").single();
    if (!error && data) {
      refresh();
      return { ok: true, id: (data as { id: string }).id };
    }
    if ((error as { code?: string } | null)?.code !== "23505") return { ok: false, error: "error_guardar" };
  }
  return { ok: false, error: "slug_duplicado" };
}

export async function setStrainPublished(id: string, published: boolean): Promise<Result> {
  await requirePermission("catalogo");
  const { data, error } = await (await createServerClient()).from("strains").update({ published }).eq("id", id).select("id");
  if (error || !data?.length) return { ok: false, error: "error_guardar" };
  refresh();
  return { ok: true };
}

/** Solo admin. Sin policy de DELETE para authenticated: va por service_role. */
export async function deleteStrain(id: string): Promise<Result> {
  await requirePermission("eliminar");
  const admin = createAdminClient();
  await admin.storage.from(BUCKET).remove([imagePath(id)]);
  const { data, error } = await admin.from("strains").delete().eq("id", id).select("id");
  if (error || !data?.length) {
    console.error("[catalogo] deleteStrain falló", { id, error });
    return { ok: false, error: "error_borrar" };
  }
  refresh();
  return { ok: true };
}

/** Sube la foto (WebP ya redimensionada en el navegador) y guarda su URL pública. */
export async function uploadStrainImage(id: string, formData: FormData): Promise<Result & { url?: string }> {
  await requirePermission("catalogo");
  const file = formData.get("image");
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: "imagen_invalida" };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "imagen_muy_grande" };
  const admin = createAdminClient();
  const { data: row } = await admin.from("strains").select("id").eq("id", id).maybeSingle();
  if (!row) return { ok: false, error: "no_encontrada" };
  const path = imagePath(id);
  const { error: upError } = await admin.storage
    .from(BUCKET)
    .upload(path, file, { contentType: "image/webp", upsert: true, cacheControl: "3600" });
  if (upError) return { ok: false, error: "error_imagen" };
  const url = `${admin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl}?v=${Date.now()}`;
  const { error } = await admin.from("strains").update({ image_url: url }).eq("id", id);
  if (error) return { ok: false, error: "error_imagen" };
  refresh();
  return { ok: true, url };
}

export async function removeStrainImage(id: string): Promise<Result> {
  await requirePermission("catalogo");
  const admin = createAdminClient();
  await admin.storage.from(BUCKET).remove([imagePath(id)]);
  const { error } = await admin.from("strains").update({ image_url: null }).eq("id", id);
  if (error) return { ok: false, error: "error_imagen" };
  refresh();
  return { ok: true };
}
