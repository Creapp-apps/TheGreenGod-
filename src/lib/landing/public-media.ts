import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { LANDING_MEDIA_KEY, parseLandingMedia, DEFAULT_SLOTS, type LandingMedia } from "./media";

// Configuración de fotos de la landing para el sitio público. Ante cualquier falla de la base
// devuelve los valores por defecto: la portada nunca se rompe por un problema de ajustes.
export async function getLandingMedia(): Promise<LandingMedia> {
  try {
    const { data } = await createAdminClient()
      .from("business_settings")
      .select("value")
      .eq("key", LANDING_MEDIA_KEY)
      .maybeSingle();
    return parseLandingMedia((data as { value?: unknown } | null)?.value);
  } catch (e) {
    console.error("[landing] getLandingMedia falló", e);
    return DEFAULT_SLOTS;
  }
}
