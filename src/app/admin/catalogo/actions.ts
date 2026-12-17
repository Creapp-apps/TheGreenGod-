"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { MAX_STRAIN_PHOTOS, photoSlot, slugify, strainSchema, type Strain, type StrainInput } from "@/lib/catalogo/strain";
import { getTenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { QuotaError } from "@/lib/usage/quotas";
import { planIncluye } from "@/lib/paciente/plans";
import { loadPlans } from "@/lib/paciente/plans-store";

const BUCKET = "strain-images";
// Ruta relativa a la carpeta de la ONG (getTenantStorage le antepone `<ONG>/`).
// Slot 1 = portada (`<id>.webp`); 2 y 3 = `<id>-2.webp`, `<id>-3.webp`. Un slot = un archivo fijo (upsert).
const imageRel = (id: string, slot = 1) => (slot === 1 ? `${id.toLowerCase()}.webp` : `${id.toLowerCase()}-${slot}.webp`);
const SLOTS = Array.from({ length: MAX_STRAIN_PHOTOS }, (_, i) => i + 1);
const parseSlot = (v: unknown) => {
  const n = v === null || v === undefined || v === "" ? 1 : Number(v);
  return Number.isInteger(n) && n >= 1 && n <= MAX_STRAIN_PHOTOS ? n : null;
};
/** Reemplaza (o quita, con url null) la foto de un slot y devuelve el campo a guardar: images ordenadas + portada. */
function withSlot(images: string[] | null | undefined, slot: number, url: string | null) {
  const next = (images ?? []).filter((u) => photoSlot(u) !== slot);
  if (url) next.push(url);
  next.sort((a, b) => photoSlot(a) - photoSlot(b));
  return { images: next, image_url: next[0] ?? null };
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = { ok: false, error: "no_encontrado" } as const;
const MAX_IMAGE_BYTES = 1_500_000;
const COLS =
  "id,slug,name,type,description,lineage,thc_pct,thc_pct_max,cbd_pct,cbd_pct_max,terpenes,effects,uses,flavors,image_url,images,profile,published,unavailable,sort_order,price_per_gram,desde_plan";

type Result = { ok: boolean; error?: string; fieldErrors?: Record<string, string> };

function refresh() {
  revalidatePath("/admin/catalogo");
  revalidatePath("/catalogo");
}

/** Nombres de los planes que incluyen esta genética (en el orden de los planes). Sin id (genética nueva) o sin planes: []. */
export async function planesDeGenetica(strainId: string | null): Promise<string[]> {
  const { tenantId } = await requirePermission("catalogo");
  if (!strainId) return [];
  const plans = await loadPlans(getTenantDb(tenantId));
  return plans.filter((p) => planIncluye(p, strainId)).map((p) => p.nombre);
}

export async function listStrains(): Promise<Strain[]> {
  const { tenantId } = await requirePermission("catalogo");
  const { data, error } = await getTenantDb(tenantId)
    .from("strains")
    .select(COLS)
    .order("sort_order")
    .order("name");
  if (error) console.error("[catalogo] listStrains falló", error);
  return (data ?? []) as Strain[];
}

export async function getStrain(id: string): Promise<Strain | null> {
  const { tenantId } = await requirePermission("catalogo");
  if (!UUID.test(id)) return null;
  const { data } = await getTenantDb(tenantId).from("strains").select(COLS).eq("id", id).maybeSingle();
  return (data as Strain | null) ?? null;
}

/** Crea (id null) o actualiza una genética. El slug se genera del nombre y no cambia al editar. */
export async function saveStrain(id: string | null, input: StrainInput): Promise<Result & { id?: string }> {
  const { tenantId } = await requirePermission("catalogo");
  const parsed = strainSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const k = String(issue.path[0] ?? "");
      if (k && !fieldErrors[k]) fieldErrors[k] = issue.message;
    }
    return { ok: false, error: "datos_invalidos", fieldErrors };
  }
  const db = getTenantDb(tenantId);
  const v = parsed.data;

  if (id) {
    if (!UUID.test(id)) return NOT_FOUND;
    const { data, error } = await db.from("strains").update(v).eq("id", id).select("id");
    if (error) return { ok: false, error: "error_guardar" };
    if (!data?.length) return NOT_FOUND;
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
  const { tenantId } = await requirePermission("catalogo");
  if (!UUID.test(id)) return NOT_FOUND;
  const { data, error } = await getTenantDb(tenantId).from("strains").update({ published }).eq("id", id).select("id");
  if (error) return { ok: false, error: "error_guardar" };
  if (!data?.length) return NOT_FOUND;
  refresh();
  return { ok: true };
}

/** Solo admin. Sin policy de DELETE para authenticated: va por getTenantDb (ONG de la sesión). */
export async function deleteStrain(id: string): Promise<Result> {
  const { tenantId } = await requirePermission("eliminar");
  if (!UUID.test(id)) return NOT_FOUND;
  const db = getTenantDb(tenantId);
  // La genética tiene que ser de la ONG de la sesión ANTES de tocar su foto.
  const { data: row } = await db.from("strains").select("id").eq("id", id).maybeSingle();
  if (!row) return NOT_FOUND;
  const { data, error } = await db.from("strains").delete().eq("id", id).select("id");
  if (error || !data?.length) {
    console.error("[catalogo] deleteStrain falló", { id, error });
    return { ok: false, error: "error_borrar" };
  }
  try {
    const storage = getTenantStorage(tenantId);
    await storage.remove(BUCKET, SLOTS.map((n) => `${tenantId}/${imageRel(id, n)}`));
  } catch (e) {
    console.error("[catalogo] deleteStrain: no se pudo borrar la foto", e);
  }
  refresh();
  return { ok: true };
}

/** Sube la foto de un slot (1–3; WebP ya redimensionada en el navegador) y guarda su URL pública. */
export async function uploadStrainImage(id: string, formData: FormData): Promise<Result & { url?: string }> {
  // El rol de la app se valida ANTES de tocar Storage: la política de storage del rol tenant_service no mira el rol.
  const { tenantId } = await requirePermission("catalogo");
  const file = formData.get("image");
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: "imagen_invalida" };
  // Bucket público: solo WebP (nunca svg/html), con extensión y contentType fijos.
  if (file.type !== "image/webp") return { ok: false, error: "imagen_invalida" };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "imagen_muy_grande" };
  const slot = parseSlot(formData.get("slot"));
  if (!slot) return { ok: false, error: "imagen_invalida" };
  if (!UUID.test(id)) return NOT_FOUND;
  const db = getTenantDb(tenantId);
  const { data: row } = await db.from("strains").select("id,images").eq("id", id).maybeSingle();
  if (!row) return NOT_FOUND;
  let url: string;
  try {
    const storage = getTenantStorage(tenantId);
    const path = await storage.upload(BUCKET, imageRel(id, slot), file, { contentType: "image/webp", upsert: true, cacheControl: "3600" });
    url = `${storage.publicUrl(BUCKET, path)}?v=${Date.now()}`;
  } catch (e) {
    if (e instanceof QuotaError) return { ok: false, error: e.code };
    console.error("[catalogo] uploadStrainImage falló", e);
    return { ok: false, error: "error_imagen" };
  }
  const { error } = await db.from("strains").update(withSlot((row as { images?: string[] }).images, slot, url)).eq("id", id);
  if (error) return { ok: false, error: "error_imagen" };
  refresh();
  return { ok: true, url };
}

export async function removeStrainImage(id: string, slot = 1): Promise<Result> {
  const { tenantId } = await requirePermission("catalogo");
  const n = parseSlot(slot);
  if (!n || !UUID.test(id)) return NOT_FOUND;
  const db = getTenantDb(tenantId);
  const { data: row } = await db.from("strains").select("id,images").eq("id", id).maybeSingle();
  if (!row) return NOT_FOUND;
  try {
    await getTenantStorage(tenantId).remove(BUCKET, [`${tenantId}/${imageRel(id, n)}`]);
  } catch (e) {
    console.error("[catalogo] removeStrainImage: no se pudo borrar el archivo", e);
  }
  const { error } = await db.from("strains").update(withSlot((row as { images?: string[] }).images, n, null)).eq("id", id);
  if (error) return { ok: false, error: "error_imagen" };
  refresh();
  return { ok: true };
}
