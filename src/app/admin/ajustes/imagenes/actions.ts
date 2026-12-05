"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { createServerClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database.types";
import { getTenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { QuotaError, QUOTA_MESSAGES } from "@/lib/usage/quotas";
import {
  BUCKET,
  BUNDLED_IMAGES,
  isAllowedSrc,
  isSlotId,
  LANDING_MEDIA_KEY,
  parseLandingMedia,
  slotSchema,
  withoutSlot,
  withSlot,
  type LandingMedia,
  type SlotConfig,
} from "@/lib/landing/media";

// El límite por defecto de una Server Action es 1 MB: el navegador comprime a WebP antes de subir.
const MAX_IMAGE_BYTES = 1_000_000;

type Result = { ok: boolean; error?: string };

function refresh() {
  revalidatePath("/admin/ajustes/imagenes");
  // La portada pública lee esta configuración.
  revalidatePath("/");
}

async function readRaw(tenantId: string): Promise<unknown> {
  const { data } = await getTenantDb(tenantId)
    .from("business_settings")
    .select("value")
    .eq("key", LANDING_MEDIA_KEY)
    .maybeSingle();
  return (data as { value?: unknown } | null)?.value ?? null;
}

export async function getLandingMediaAdmin(): Promise<LandingMedia> {
  await requirePermission("ajustes");
  const { data, error } = await (await createServerClient())
    .from("business_settings")
    .select("value")
    .eq("key", LANDING_MEDIA_KEY)
    .maybeSingle();
  if (error) console.error("[landing] getLandingMediaAdmin falló", error);
  return parseLandingMedia((data as { value?: unknown } | null)?.value);
}

/** Guarda la configuración de un slot. business_settings se escribe con getTenantDb (ONG de la sesión). */
export async function saveLandingSlot(id: string, input: SlotConfig): Promise<Result> {
  const { tenantId } = await requirePermission("ajustes");
  if (!isSlotId(id)) return { ok: false, error: "slot_invalido" };
  const parsed = slotSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "datos_invalidos" };
  if (!isAllowedSrc(parsed.data.src, process.env.NEXT_PUBLIC_SUPABASE_URL, tenantId)) {
    return { ok: false, error: "imagen_no_permitida" };
  }
  try {
    const value = withSlot(await readRaw(tenantId), id, parsed.data);
    const { error } = await getTenantDb(tenantId)
      .from("business_settings")
      .upsert({ tenant_id: tenantId, key: LANDING_MEDIA_KEY, value: value as NonNullable<Json>, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,key" });
    if (error) throw error;
  } catch (e) {
    console.error("[landing] saveLandingSlot falló", e);
    return { ok: false, error: "error_guardar" };
  }
  refresh();
  return { ok: true };
}

/** Vuelve el slot a su foto y ajustes originales. */
export async function resetLandingSlot(id: string): Promise<Result> {
  const { tenantId } = await requirePermission("ajustes");
  if (!isSlotId(id)) return { ok: false, error: "slot_invalido" };
  try {
    const value = withoutSlot(await readRaw(tenantId), id);
    const { error } = await getTenantDb(tenantId)
      .from("business_settings")
      .upsert({ tenant_id: tenantId, key: LANDING_MEDIA_KEY, value: value as NonNullable<Json>, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,key" });
    if (error) throw error;
  } catch (e) {
    console.error("[landing] resetLandingSlot falló", e);
    return { ok: false, error: "error_guardar" };
  }
  refresh();
  return { ok: true };
}

/** Sube una foto (WebP ya redimensionada en el navegador) a la biblioteca. */
export async function uploadLandingImage(formData: FormData): Promise<Result & { url?: string }> {
  // El rol de la app se valida ANTES de tocar Storage: la política de storage del rol tenant_service no mira el rol.
  const { tenantId } = await requirePermission("ajustes");
  const file = formData.get("image");
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: "imagen_invalida" };
  if (file.type !== "image/webp") return { ok: false, error: "imagen_invalida" };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "imagen_muy_grande" };
  // Bucket público: solo WebP (nunca svg/html), con extensión y contentType fijos.
  try {
    const storage = getTenantStorage(tenantId);
    const path = await storage.upload(BUCKET, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.webp`, file, { contentType: "image/webp", cacheControl: "31536000" });
    return { ok: true, url: storage.publicUrl(BUCKET, path) };
  } catch (e) {
    if (e instanceof QuotaError) return { ok: false, error: e.code };
    console.error("[landing] uploadLandingImage falló", e);
    return { ok: false, error: "error_imagen" };
  }
}

export type LibraryImage = { src: string; label: string };

/** Fotos incluidas + las que subió el admin (las más nuevas primero), solo de la carpeta de la ONG. */
export async function listLandingImages(): Promise<LibraryImage[]> {
  const { tenantId } = await requirePermission("ajustes");
  const out: LibraryImage[] = [...BUNDLED_IMAGES];
  try {
    // El listado va con la sesión del usuario: la política landing_media_tenant_rw (0031) lo acota a la carpeta de
    // su ONG y al rol admin. getTenantStorage no lista a propósito (sin list/download/move/copy).
    const storage = getTenantStorage(tenantId);
    const { data } = await (await createServerClient()).storage
      .from(BUCKET)
      .list(tenantId, { limit: 100, sortBy: { column: "created_at", order: "desc" } });
    const uploaded = (data ?? [])
      .filter((f) => /^[A-Za-z0-9._-]+\.webp$/.test(f.name))
      .map((f) => ({ src: storage.publicUrl(BUCKET, `${tenantId}/${f.name}`), label: "Subida por el equipo" }));
    out.unshift(...uploaded);
  } catch (e) {
    console.error("[landing] listLandingImages falló", e);
  }
  return out;
}
