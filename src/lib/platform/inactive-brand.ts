import "server-only";
import { BRAND_ASSET_BUCKET } from "@/lib/brand/assets";
import { brandingFromRow, type Branding, type BrandingRow } from "@/lib/brand/branding";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { createPlatformClient } from "./db";

/**
 * Marca de una ONG SUSPENDIDA o CANCELADA para la página de servicio no disponible (proxy: 503). getTenantDb rechaza
 * las ONG inactivas, así que esta lectura va por el cliente de plataforma, acotada a la fila de marca de ese `tenantId`
 * (el de la firma del proxy, nunca de input). Solo lee nombre, frase, colores y rutas de logo (datos públicos de la
 * marca); nada de negocio. Devuelve null si la ONG no está suspendida/cancelada (la página responde 404 entonces).
 * Un error de lectura de la marca no tira la página: marca base con el nombre de la ONG.
 */
export async function getInactiveTenantBrand(tenantId: string, fallbackName?: string): Promise<Branding | null> {
  if (tenantId === PLATFORM_TENANT_ID) return null;
  const db = createPlatformClient();
  const t = await db.from("tenants").select("name, status").eq("id", tenantId).maybeSingle();
  if (t.error || !t.data) {
    // Nunca 500: el proxy ya verificó que la ONG está inactiva (firma). Marca base con el nombre firmado y sin logo.
    console.error("[plataforma] no se pudo leer la ONG inactiva", { code: t.error?.code });
    return brandingFromRow(null, { id: tenantId, name: fallbackName ?? "" }, () => null);
  }
  if (t.data.status !== "suspended" && t.data.status !== "cancelled") return null;

  const b = await db
    .from("tenant_branding")
    .select(
      "display_name,tagline,logo_mark_path,logo_wordmark_path,favicon_path,og_image_path,color_primary,color_primary_dark,color_tint,color_accent,color_night,color_on_night,color_on_night_dim,color_line,color_mist,color_ink,color_muted",
    )
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (b.error) console.error("[plataforma] no se pudo leer la marca de una ONG inactiva", { code: b.error.code });
  const publicUrl = (path: string) => {
    // solo rutas de ESTA ONG (el bucket de marca guarda `<tenantId>/...`)
    if (!path.startsWith(`${tenantId}/`) || path.includes("..")) return null;
    return db.storage.from(BRAND_ASSET_BUCKET).getPublicUrl(path).data.publicUrl;
  };
  return brandingFromRow((b.data as BrandingRow | null) ?? null, { id: tenantId, name: t.data.name }, publicUrl);
}
