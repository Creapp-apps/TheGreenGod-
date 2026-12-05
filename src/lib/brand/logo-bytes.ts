import "server-only";
import { getTenantStorage } from "@/lib/tenant/storage";
import { BRAND_ASSET_BUCKET, BRAND_ASSET_KINDS, BRAND_ASSET_MAX_BYTES, dimensionsOk, imageDimensions, isBrandAssetPath, sniffImageType } from "./assets";

export const LOGO_FETCH_TIMEOUT_MS = 3000;
const PROBE = "brand/mark-00000000-0000-4000-8000-000000000000.png";

/**
 * Descarga el logo de la ONG `tenantId` para incrustarlo en un PDF. Devuelve null ante CUALQUIER problema (nunca lanza):
 * - la URL tiene que ser http(s), del mismo origen que Storage y con ruta `/<bucket>/<tenantId>/brand/<kind>-<uuid>.<ext>`
 *   de ESTA ONG (isBrandAssetPath): un logo de otra ONG o una URL externa no se pide;
 * - sin redirecciones, con tiempo límite de 3 s y tope de BRAND_ASSET_MAX_BYTES;
 * - dimensiones de la cabecera dentro del tope (4096 px por lado, 4 M píxeles) antes de incrustar;
 * - solo PNG o JPEG por firma de bytes: pdf-lib no incrusta WebP, así que un logo WebP sale como "sin logo".
 */
export async function fetchLogoBytes(url: string | null, tenantId: string): Promise<Uint8Array | null> {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.search || u.hash || u.username || u.password) return null;
    const storage = getTenantStorage(tenantId);
    const origin = new URL(storage.publicUrl(BRAND_ASSET_BUCKET, `${tenantId}/${PROBE}`)).origin;
    if (u.origin !== origin) return null;
    const marker = `/${BRAND_ASSET_BUCKET}/`;
    const at = u.pathname.indexOf(marker);
    if (at < 0) return null;
    const path = decodeURIComponent(u.pathname.slice(at + marker.length));
    if (!BRAND_ASSET_KINDS.some((k) => isBrandAssetPath(tenantId, k, path))) return null;

    const res = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(LOGO_FETCH_TIMEOUT_MS), cache: "no-store" });
    if (!res.ok) return null;
    const declared = Number(res.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > BRAND_ASSET_MAX_BYTES) return null;
    // Lectura con tope: no se confía en content-length.
    const reader = res.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > BRAND_ASSET_MAX_BYTES) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let off = 0;
    for (const c of chunks) {
      bytes.set(c, off);
      off += c.byteLength;
    }
    const type = sniffImageType(bytes);
    if (type !== "image/png" && type !== "image/jpeg") return null;
    // Antes de que pdf-lib decodifique: una cabecera que declara miles de píxeles por lado (o ilegible) no se incrusta.
    const dims = imageDimensions(bytes, type);
    if (!dims ? type === "image/png" : !dimensionsOk(dims)) return null;
    return bytes;
  } catch {
    return null;
  }
}
