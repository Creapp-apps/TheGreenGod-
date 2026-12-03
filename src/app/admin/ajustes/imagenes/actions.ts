"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerClient } from "@/lib/supabase/server";
import { DEFAULT_TENANT_ID, tenantPath } from "@/lib/tenant/constants";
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

async function readRaw(): Promise<unknown> {
  const { data } = await createAdminClient()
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

/** Guarda la configuración de un slot. business_settings solo se escribe con service_role. */
export async function saveLandingSlot(id: string, input: SlotConfig): Promise<Result> {
  await requirePermission("ajustes");
  if (!isSlotId(id)) return { ok: false, error: "slot_invalido" };
  const parsed = slotSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "datos_invalidos" };
  if (!isAllowedSrc(parsed.data.src, process.env.NEXT_PUBLIC_SUPABASE_URL, DEFAULT_TENANT_ID)) {
    return { ok: false, error: "imagen_no_permitida" };
  }
  try {
    const value = withSlot(await readRaw(), id, parsed.data);
    const { error } = await createAdminClient()
      .from("business_settings")
      .upsert({ key: LANDING_MEDIA_KEY, value, updated_at: new Date().toISOString() });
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
  await requirePermission("ajustes");
  if (!isSlotId(id)) return { ok: false, error: "slot_invalido" };
  try {
    const value = withoutSlot(await readRaw(), id);
    const { error } = await createAdminClient()
      .from("business_settings")
      .upsert({ key: LANDING_MEDIA_KEY, value, updated_at: new Date().toISOString() });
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
  await requirePermission("ajustes");
  const file = formData.get("image");
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: "imagen_invalida" };
  if (file.type !== "image/webp") return { ok: false, error: "imagen_invalida" };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "imagen_muy_grande" };
  const admin = createAdminClient();
  const path = tenantPath(DEFAULT_TENANT_ID, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.webp`);
  const { error } = await admin.storage
    .from(BUCKET)
    .upload(path, file, { contentType: "image/webp", cacheControl: "31536000" });
  if (error) {
    console.error("[landing] uploadLandingImage falló", error);
    return { ok: false, error: "error_imagen" };
  }
  return { ok: true, url: admin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl };
}

export type LibraryImage = { src: string; label: string };

/** Fotos incluidas + las que subió el admin (las más nuevas primero), solo de la carpeta de la ONG. */
export async function listLandingImages(): Promise<LibraryImage[]> {
  await requirePermission("ajustes");
  const out: LibraryImage[] = [...BUNDLED_IMAGES];
  try {
    const admin = createAdminClient();
    const { data } = await admin.storage
      .from(BUCKET)
      .list(DEFAULT_TENANT_ID, { limit: 100, sortBy: { column: "created_at", order: "desc" } });
    const uploaded = (data ?? [])
      .filter((f) => f.name.endsWith(".webp"))
      .map((f) => ({
        src: admin.storage.from(BUCKET).getPublicUrl(tenantPath(DEFAULT_TENANT_ID, f.name)).data.publicUrl,
        label: "Subida por el equipo",
      }));
    out.unshift(...uploaded);
  } catch (e) {
    console.error("[landing] listLandingImages falló", e);
  }
  return out;
}
