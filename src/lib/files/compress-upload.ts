/**
 * Compresión automática, en el navegador, de archivos que superan el límite de subida. Pura salvo `uploadDeps`
 * (Canvas / pdf-lib), que los tests reemplazan por fakes. El servidor sigue validando tipo y peso: esto solo evita que
 * la persona tenga que achicar el archivo a mano.
 *
 * Criterio «sin perder información»:
 *  - Un archivo que ya entra en el límite pasa sin tocar.
 *  - Imágenes: se mantiene el tamaño en píxeles y se baja la calidad de a poco, de la más alta a la más baja; recién
 *    si no alcanza se achica la resolución, sin pasar de MIN_LONG_SIDE (por debajo el texto de un documento deja de
 *    leerse). Se usa lo primero que entra: el mínimo de pérdida necesario.
 *  - PDF: si lleva imágenes JPEG (un escaneo), se recomprimen de la calidad más alta a la más baja hasta que entre
 *    (ver pdf-recompress.ts); si no, se reescribe sin pérdida. Si aun así pesa de más, se avisa con un mensaje claro.
 */
import { browserDeps, type CompressDeps, type Decoded } from "@/lib/brand/compress-image";

export type UploadImageType = "image/png" | "image/jpeg" | "image/webp";
const IMAGE_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp"];
const EXT: Record<UploadImageType, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/** Calidades de más alta a más baja: la primera que entra en el límite es la elegida. */
const QUALITIES = [0.95, 0.9, 0.85, 0.8, 0.72, 0.64];
const SHRINK = 0.85;
const MAX_ROUNDS = 8;
/** Lado largo mínimo al que se achica una imagen: debajo de esto un documento escaneado ya no se lee bien. */
export const MIN_LONG_SIDE = 1600;
/** Margen bajo el límite, para no quedar justo en el borde (los multipart agregan bytes). */
const HEADROOM = 0.97;

export type UploadCompressErrorCode = "peso_imagen" | "peso_pdf" | "decodificar";
export const UPLOAD_COMPRESS_MESSAGES: Record<UploadCompressErrorCode, string> = {
  peso_imagen: "No logramos achicar la imagen lo suficiente sin que deje de leerse. Probá con una foto o escaneo de menor resolución.",
  peso_pdf: "El PDF pesa más de lo permitido y no se puede achicar sin perder calidad. Probá exportarlo de nuevo con una calidad menor o subí sus páginas como imágenes.",
  decodificar: "No pudimos leer el archivo para achicarlo. Probá con otro.",
};

export class UploadCompressError extends Error {
  constructor(readonly code: UploadCompressErrorCode) {
    super(UPLOAD_COMPRESS_MESSAGES[code]);
    this.name = "UploadCompressError";
  }
}

export type UploadDeps = CompressDeps & {
  /** Achica el PDF hasta `goalBytes` (o lo reescribe sin pérdida). Devuelve los bytes nuevos. */
  optimizePdf: (file: Blob, goalBytes: number, onProgress?: (fraction: number) => void) => Promise<{ bytes: Uint8Array; lossy?: boolean }>;
};

const baseName = (n: string) => n.replace(/\.[^.]+$/, "") || "documento";

/** `reduced`: hizo falta bajar la resolución de las imágenes; conviene avisar a quien sube para que revise que se lea. */
export type CompressResult = { file: File; compressed: boolean; before: number; after: number; reduced: boolean };

/** Devuelve el archivo listo para subir (o el mismo si ya entra en `limitBytes`). Lanza UploadCompressError. */
export async function compressForUpload(file: File, limitBytes: number, deps: UploadDeps = uploadDeps, onProgress?: (fraction: number) => void): Promise<CompressResult> {
  const same: CompressResult = { file, compressed: false, before: file.size, after: file.size, reduced: false };
  if (file.size <= limitBytes) return same;
  const goal = Math.floor(limitBytes * HEADROOM);

  if (file.type === "application/pdf") {
    let res: { bytes: Uint8Array; lossy?: boolean };
    try {
      res = await deps.optimizePdf(file, goal, onProgress);
    } catch {
      throw new UploadCompressError("decodificar");
    }
    if (res.bytes.byteLength === 0 || res.bytes.byteLength > limitBytes) throw new UploadCompressError("peso_pdf");
    const out = new File([res.bytes as BlobPart], file.name, { type: "application/pdf" });
    return { file: out, compressed: true, before: file.size, after: out.size, reduced: !!res.lossy };
  }

  if (!IMAGE_TYPES.includes(file.type)) return same; // otro tipo: lo rechaza la validación de formato
  const inType = file.type as UploadImageType;
  // JPEG sigue JPEG; PNG/WebP salen como WebP (más liviano y conserva la transparencia).
  const outType: UploadImageType = inType === "image/jpeg" ? "image/jpeg" : "image/webp";

  let img: Decoded;
  try {
    img = await deps.decode(file);
  } catch {
    throw new UploadCompressError("decodificar");
  }
  try {
    if (!(img.width > 0 && img.height > 0)) throw new UploadCompressError("decodificar");
    let { width, height } = img;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      for (const q of QUALITIES) {
        const blob = await deps.encode(img, width, height, outType, q);
        if (blob && blob.size > 0 && blob.size <= goal) {
          const t = (IMAGE_TYPES.includes(blob.type) ? blob.type : outType) as UploadImageType;
          const out = new File([blob], `${baseName(file.name)}.${EXT[t]}`, { type: t });
          return { file: out, compressed: true, before: file.size, after: out.size, reduced: width !== img.width || height !== img.height };
        }
      }
      // No entró ni con la calidad más baja: achicar píxeles, sin bajar del lado largo mínimo.
      if (Math.max(width, height) * SHRINK < MIN_LONG_SIDE) break;
      width = Math.max(1, Math.round(width * SHRINK));
      height = Math.max(1, Math.round(height * SHRINK));
    }
    throw new UploadCompressError("peso_imagen");
  } finally {
    img.close?.();
  }
}

export const uploadDeps: UploadDeps = {
  ...browserDeps,
  async optimizePdf(file, goalBytes, onProgress) {
    const data = new Uint8Array(await file.arrayBuffer());
    const { recompressPdf, browserRecode } = await import("./pdf-recompress");
    const done = await recompressPdf(data, goalBytes, browserRecode, onProgress);
    if (done) return done;
    // Sin imágenes recomprimibles (o ni así entra): reescritura sin pérdida; el llamador valida el peso.
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(data, { updateMetadata: false });
    return { bytes: await doc.save({ useObjectStreams: true }) };
  },
};
