/**
 * Compresión de logos en el navegador, antes de subirlos. Pura salvo `browserDeps` (Canvas / createImageBitmap),
 * que se puede reemplazar por fakes en los tests. El servidor sigue validando todo (tipo por firma, 512 KB, 4096 px):
 * esto solo evita que la persona tenga que preocuparse por el peso o el tamaño.
 */
export type LogoKind = "mark" | "wordmark" | "favicon" | "og";
export type LogoType = "image/png" | "image/jpeg" | "image/webp";

/** Caja máxima (ancho x alto) por tipo de logo: la imagen entra entera, sin deformarse y sin agrandarse. */
export const LOGO_TARGETS: Record<LogoKind, { w: number; h: number }> = {
  mark: { w: 512, h: 512 },
  wordmark: { w: 1024, h: 512 },
  favicon: { w: 256, h: 256 },
  og: { w: 1200, h: 630 },
};

const ACCEPTED: readonly LogoType[] = ["image/png", "image/jpeg", "image/webp"];
const QUALITIES = [0.92, 0.82, 0.7, 0.58, 0.45];
const MAX_ROUNDS = 6;
const SHRINK = 0.75;
const MIN_SIDE = 16;

export type CompressErrorCode = "tipo" | "decodificar" | "peso";
export const COMPRESS_ERROR_MESSAGES: Record<CompressErrorCode, string> = {
  tipo: "El archivo tiene que ser una imagen PNG, JPG o WebP. No se aceptan SVG ni otros formatos.",
  decodificar: "No pudimos leer la imagen. Probá con otro archivo PNG, JPG o WebP.",
  peso: "No logramos achicar la imagen lo suficiente. Probá con una más simple.",
};

export class CompressError extends Error {
  constructor(readonly code: CompressErrorCode) {
    super(COMPRESS_ERROR_MESSAGES[code]);
    this.name = "CompressError";
  }
}

export type Decoded = { width: number; height: number; source: unknown; close?: () => void };
export type CompressDeps = {
  decode: (file: Blob) => Promise<Decoded>;
  /** Devuelve el blob codificado (su `type` puede diferir del pedido si el navegador no soporta ese formato) o null. */
  encode: (img: Decoded, width: number, height: number, type: LogoType, quality: number) => Promise<Blob | null>;
};

/** Escala para que (w,h) entre en la caja sin agrandar. */
export function fitSize(w: number, h: number, box: { w: number; h: number }): { width: number; height: number } {
  const scale = Math.min(1, box.w / w, box.h / h);
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** Tipo declarado, o por extensión si el navegador lo manda vacío. SVG nunca entra. */
export function detectLogoType(file: { type: string; name: string }): LogoType | null {
  const t = file.type.toLowerCase();
  if ((ACCEPTED as readonly string[]).includes(t)) return t as LogoType;
  if (t) return null;
  const ext = file.name.toLowerCase().split(".").pop();
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "webp") return "image/webp";
  return null;
}

const EXT: Record<LogoType, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const baseName = (n: string) => n.replace(/\.[^.]+$/, "") || "logo";

/**
 * Devuelve el archivo listo para subir. Si ya cumple (peso y tamaño) pasa sin tocar.
 * PNG/WebP salen como WebP (conserva transparencia); JPEG sigue JPEG. Baja calidad y, si hace falta, tamaño,
 * en un bucle acotado (MAX_ROUNDS x QUALITIES) que siempre termina.
 */
export async function compressLogo(file: File, kind: LogoKind, limitBytes: number, deps: CompressDeps = browserDeps): Promise<File> {
  const type = detectLogoType(file);
  if (!type) throw new CompressError("tipo");
  let img: Decoded;
  try {
    img = await deps.decode(file);
  } catch {
    throw new CompressError("decodificar");
  }
  try {
    if (!(img.width > 0 && img.height > 0)) throw new CompressError("decodificar");
    const box = LOGO_TARGETS[kind];
    const target = fitSize(img.width, img.height, box);
    const fits = target.width === img.width && target.height === img.height;
    if (fits && file.size <= limitBytes) return file;

    const outType: LogoType = type === "image/jpeg" ? "image/jpeg" : "image/webp";
    let { width, height } = target;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      for (const q of QUALITIES) {
        const blob = await deps.encode(img, width, height, outType, q);
        if (blob && blob.size > 0 && blob.size <= limitBytes) {
          const t = (ACCEPTED as readonly string[]).includes(blob.type) ? (blob.type as LogoType) : outType;
          return new File([blob], `${baseName(file.name)}.${EXT[t]}`, { type: t });
        }
      }
      if (Math.min(width, height) <= MIN_SIDE) break;
      width = Math.max(1, Math.round(width * SHRINK));
      height = Math.max(1, Math.round(height * SHRINK));
    }
    throw new CompressError("peso");
  } finally {
    img.close?.();
  }
}

export const browserDeps: CompressDeps = {
  async decode(file) {
    const bmp = await createImageBitmap(file);
    return { width: bmp.width, height: bmp.height, source: bmp, close: () => bmp.close() };
  },
  encode(img, width, height, type, quality) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return Promise.resolve(null);
    if (type === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img.source as ImageBitmap, 0, 0, width, height);
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
  },
};
