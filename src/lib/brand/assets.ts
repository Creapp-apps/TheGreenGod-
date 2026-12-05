import "server-only";
import { randomUUID } from "node:crypto";
import { getTenantStorage, type TenantBucket } from "@/lib/tenant/storage";

/**
 * Logos de una ONG: bucket público `landing-media`, carpeta `<tenant_id>/brand/` (getTenantStorage).
 * - Solo PNG, WebP o JPEG de hasta 512 KB. Sin SVG: puede traer scripts.
 * - El tipo se decide por los primeros bytes del archivo (firma), no por el nombre ni por el tipo que manda el
 *   navegador. Si el tipo declarado no coincide con la firma, se rechaza.
 * - El nombre lo arma el servidor: `<kind>-<uuid>.<ext>`, con la extensión del tipo verificado.
 * - Cada subida es un archivo nuevo (uuid): se puede guardar en caché un año sin riesgo de ver uno viejo.
 * - La URL pública sirve el archivo; listar la carpeta no está permitido (TenantStorage no tiene list).
 * El permiso (solo Presidente) lo controla la action que llama, ANTES de llamar (Task 9).
 */

export type BrandAssetKind = "mark" | "wordmark" | "favicon" | "og";
export const BRAND_ASSET_KINDS: readonly BrandAssetKind[] = Object.freeze(["mark", "wordmark", "favicon", "og"] as const);

export const BRAND_ASSET_MAX_BYTES = 512_000;
export const BRAND_ASSET_TYPES = Object.freeze(["image/png", "image/webp", "image/jpeg"] as const);
export type BrandAssetType = (typeof BRAND_ASSET_TYPES)[number];

export const BRAND_ASSET_BUCKET: TenantBucket = "landing-media";
/** Un año: el nombre lleva uuid, así que un logo nuevo siempre es otra URL. */
export const BRAND_ASSET_CACHE_CONTROL = "31536000";

const EXT: Record<BrandAssetType, string> = { "image/png": "png", "image/webp": "webp", "image/jpeg": "jpg" };
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export type BrandAssetErrorCode = "tipo" | "tamano" | "kind";

export class BrandAssetError extends Error {
  constructor(readonly code: BrandAssetErrorCode) {
    super(`uploadBrandAsset: ${code}`);
    this.name = "BrandAssetError";
  }
}

const startsWith = (b: Uint8Array, sig: readonly number[], at = 0) => b.length >= at + sig.length && sig.every((x, i) => b[at + i] === x);

/** Tipo real según la firma de bytes. null si no es PNG, WebP ni JPEG. */
export function sniffImageType(bytes: Uint8Array): BrandAssetType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  // RIFF....WEBP
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

/** ¿`path` es una ruta de logo de tipo `kind` generada por uploadBrandAsset para esta ONG? */
export function isBrandAssetPath(tenantId: string, kind: BrandAssetKind, path: unknown): path is string {
  if (typeof path !== "string" || !(BRAND_ASSET_KINDS as readonly string[]).includes(kind)) return false;
  return new RegExp(`^${tenantId.replace(/[^0-9a-f-]/g, "_")}/brand/${kind}-${UUID}\\.(png|webp|jpg)$`).test(path);
}

/**
 * Sube un logo de la ONG `tenantId` (de la sesión verificada). Devuelve la ruta completa
 * `<tenant_id>/brand/<kind>-<uuid>.<ext>`. Lanza BrandAssetError si el tipo, el tamaño o el kind no valen,
 * sin llamar a Storage.
 */
export async function uploadBrandAsset(tenantId: string, kind: BrandAssetKind, file: { bytes: ArrayBuffer; type: string }): Promise<string> {
  if (!(BRAND_ASSET_KINDS as readonly string[]).includes(kind)) throw new BrandAssetError("kind");
  if (!file || !(file.bytes instanceof ArrayBuffer)) throw new BrandAssetError("tipo");
  const size = file.bytes.byteLength;
  if (size === 0 || size > BRAND_ASSET_MAX_BYTES) throw new BrandAssetError("tamano");
  if (!(BRAND_ASSET_TYPES as readonly string[]).includes(file.type)) throw new BrandAssetError("tipo");
  const real = sniffImageType(new Uint8Array(file.bytes, 0, Math.min(size, 16)));
  if (real === null || real !== file.type) throw new BrandAssetError("tipo");

  const full = await getTenantStorage(tenantId).upload(BRAND_ASSET_BUCKET, `brand/${kind}-${randomUUID()}.${EXT[real]}`, file.bytes, {
    contentType: real,
    upsert: false,
    cacheControl: BRAND_ASSET_CACHE_CONTROL,
  });
  if (!isBrandAssetPath(tenantId, kind, full)) throw new Error("uploadBrandAsset: Storage devolvió otra ruta");
  return full;
}
