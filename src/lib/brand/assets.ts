import "server-only";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { getTenantStorage, type TenantBucket } from "@/lib/tenant/storage";

/**
 * Logos de una ONG: bucket público `landing-media`, carpeta `<tenant_id>/brand/` (getTenantStorage).
 * - Solo PNG, WebP o JPEG de hasta 512 KB. Sin SVG: puede traer scripts.
 * - El tipo se decide por los primeros bytes del archivo (firma), no por el nombre ni por el tipo que manda el
 *   navegador. Si el tipo declarado no coincide con la firma, se rechaza. Además el archivo se decodifica entero con
 *   sharp (decodeLogo) y no puede traer bytes después del final de la imagen (un PNG válido con HTML pegado al final se rechaza).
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

export type BrandAssetErrorCode = "tipo" | "tamano" | "kind" | "dimensiones";

/** Tope de dimensiones: un PNG chico en bytes puede declarar 30000x30000 y agotar la memoria al decodificarlo. */
export const BRAND_ASSET_MAX_SIDE = 4096;
export const BRAND_ASSET_MAX_PIXELS = 4_000_000;
export const BRAND_ASSET_DIMENSIONS_MESSAGE = "La imagen es demasiado grande: usá una de hasta 4096 px por lado y 4 millones de píxeles.";

export class BrandAssetError extends Error {
  constructor(readonly code: BrandAssetErrorCode) {
    super(code === "dimensiones" ? BRAND_ASSET_DIMENSIONS_MESSAGE : `uploadBrandAsset: ${code}`);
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

/**
 * Dimensiones declaradas por la cabecera. PNG: estricto (firma completa + IHDR primero, ancho/alto en bytes 16–23);
 * si la cabecera está truncada o mal formada devuelve null. JPEG (marcador SOF) y WebP (VP8/VP8L/VP8X): lectura barata;
 * null si no se pueden leer. Solo mira cabeceras, nunca decodifica.
 */
export function imageDimensions(bytes: Uint8Array, type: BrandAssetType): { w: number; h: number } | null {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (type === "image/png") {
    if (bytes.length < 33 || !startsWith(bytes, [0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8)) return null;
    return { w: dv.getUint32(16), h: dv.getUint32(20) };
  }
  if (type === "image/jpeg") {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const m = bytes[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: dv.getUint16(i + 5), w: dv.getUint16(i + 7) };
      i += 2 + dv.getUint16(i + 2);
    }
    return null;
  }
  if (bytes.length < 30) return null;
  const fourcc = String.fromCharCode(...bytes.subarray(12, 16));
  if (fourcc === "VP8X") return { w: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)), h: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) };
  if (fourcc === "VP8L" && bytes[20] === 0x2f) {
    const b = dv.getUint32(21, true);
    return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 };
  }
  if (fourcc === "VP8 ") return { w: dv.getUint16(26, true) & 0x3fff, h: dv.getUint16(28, true) & 0x3fff };
  return null;
}

const ASCII = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

/** Bytes que sobran después del final de la imagen (0 si el archivo termina donde termina la imagen). */
function trailingBytes(bytes: Uint8Array, type: BrandAssetType): number {
  const end = bytes.length;
  if (type === "image/png") {
    // recorre los chunks hasta IEND (largo + tipo + datos + CRC)
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let i = 8;
    while (i + 12 <= end) {
      const len = dv.getUint32(i);
      if (startsWith(bytes, ASCII("IEND"), i + 4)) return end - (i + 12 + len);
      i += 12 + len;
    }
    return end; // sin IEND: no es un PNG completo
  }
  if (type === "image/webp") {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const riff = dv.getUint32(4, true) + 8;
    return end - Math.min(end, riff + (riff % 2));
  }
  // JPEG: el último EOI (FF D9) tiene que ser el final del archivo (se toleran ceros de relleno).
  let j = end;
  while (j > 0 && bytes[j - 1] === 0) j--;
  return j >= 2 && bytes[j - 2] === 0xff && bytes[j - 1] === 0xd9 ? end - j : end;
}

/**
 * Decodifica el logo de verdad (sharp/libvips): rechaza (BrandAssetError "tipo") todo archivo que no decodifica o que
 * trae datos pegados después del final de la imagen (p. ej. un PNG real con HTML añadido). La firma por cabecera
 * (sniffImageType) deja de ser la única barrera. Devuelve el tipo y las dimensiones reales.
 */
export async function decodeLogo(bytes: Uint8Array): Promise<{ type: BrandAssetType; w: number; h: number }> {
  const claimed = sniffImageType(bytes);
  if (claimed === null) throw new BrandAssetError("tipo");
  try {
    if (trailingBytes(bytes, claimed) > 0) throw new BrandAssetError("tipo");
    const opts = { limitInputPixels: BRAND_ASSET_MAX_PIXELS, failOn: "error" } as const;
    const meta = await sharp(bytes, opts).metadata();
    await sharp(bytes, opts).raw().toBuffer(); // decodifica todos los píxeles: un archivo truncado o corrupto lanza
    const real: BrandAssetType | null = meta.format === "png" ? "image/png" : meta.format === "jpeg" ? "image/jpeg" : meta.format === "webp" ? "image/webp" : null;
    if (real === null || real !== claimed || !meta.width || !meta.height) throw new BrandAssetError("tipo");
    return { type: real, w: meta.width, h: meta.height };
  } catch (e) {
    if (e instanceof BrandAssetError) throw e;
    throw new BrandAssetError("tipo");
  }
}

/** ¿Las dimensiones entran en el tope (4096 por lado, 4 millones de píxeles)? */
export const dimensionsOk = (d: { w: number; h: number }): boolean =>
  d.w > 0 && d.h > 0 && d.w <= BRAND_ASSET_MAX_SIDE && d.h <= BRAND_ASSET_MAX_SIDE && d.w * d.h <= BRAND_ASSET_MAX_PIXELS;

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
  // PNG: cabecera obligatoria y dentro del tope (lo decodifica pdf-lib). JPEG/WebP: se rechaza si declaran más del tope.
  const dims = imageDimensions(new Uint8Array(file.bytes), real);
  if (real === "image/png" ? !dims || !dimensionsOk(dims) : dims !== null && !dimensionsOk(dims)) throw new BrandAssetError("dimensiones");
  // Decodificación real: lo que no decodifica (o trae datos pegados al final) no se sube.
  const decoded = await decodeLogo(new Uint8Array(file.bytes));
  if (decoded.type !== real) throw new BrandAssetError("tipo");
  if (!dimensionsOk(decoded)) throw new BrandAssetError("dimensiones");

  const full = await getTenantStorage(tenantId).upload(BRAND_ASSET_BUCKET, `brand/${kind}-${randomUUID()}.${EXT[real]}`, file.bytes, {
    contentType: real,
    upsert: false,
    cacheControl: BRAND_ASSET_CACHE_CONTROL,
  });
  if (!isBrandAssetPath(tenantId, kind, full)) throw new Error("uploadBrandAsset: Storage devolvió otra ruta");
  return full;
}
