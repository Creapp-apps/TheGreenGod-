/**
 * Achica un PDF de escaneos recomprimiendo las imágenes JPEG que lleva dentro (casi todo el peso de un documento
 * escaneado). El texto, las páginas y el orden no se tocan. Se prueba de la calidad más alta a la más baja y se usa el
 * primer nivel que entra en el objetivo. Los niveles `lossy` (último recurso) bajan la resolución de las imágenes: se
 * usan solo si los anteriores no alcanzan, y se avisa a quien sube para que revise que se lea.
 *
 * Solo toca imágenes JPEG de 8 bits en DeviceRGB/DeviceGray, sin máscara ni tabla Decode. Lo demás queda como está.
 * `recode` (Canvas en el navegador) se inyecta para poder probar la lógica sin navegador.
 */
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, type PDFRef } from "pdf-lib";

export type Recoded = { bytes: Uint8Array; width: number; height: number };
export type Recode = (jpeg: Uint8Array, width: number, height: number, maxSide: number, quality: number) => Promise<Recoded | null>;

/** De la más alta a la más baja: calidad JPEG y lado largo máximo en píxeles. */
export const PDF_LEVELS: readonly { q: number; maxSide: number; lossy?: boolean }[] = [
  { q: 0.85, maxSide: 2600 },
  { q: 0.78, maxSide: 2200 },
  { q: 0.7, maxSide: 1900 },
  { q: 0.62, maxSide: 1700 },
  { q: 0.55, maxSide: 1600 },
  // Último recurso: escaneos que ya vienen de baja resolución y no achican con calidad sola.
  { q: 0.7, maxSide: 1100, lossy: true },
  { q: 0.65, maxSide: 950, lossy: true },
  { q: 0.6, maxSide: 800, lossy: true },
];

export type PdfResult = { bytes: Uint8Array; lossy: boolean };

type Img = { ref: PDFRef; stream: PDFRawStream; width: number; height: number };

const num = (v: unknown): number | null => (v instanceof PDFNumber ? v.asNumber() : null);

function collectImages(doc: PDFDocument): Img[] {
  const out: Img[] = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    if (d.get(PDFName.of("Subtype"))?.toString() !== "/Image") continue;
    if (d.get(PDFName.of("Filter"))?.toString() !== "/DCTDecode") continue;
    const cs = d.get(PDFName.of("ColorSpace"))?.toString();
    if (cs !== "/DeviceRGB" && cs !== "/DeviceGray") continue;
    if (d.has(PDFName.of("Decode")) || d.has(PDFName.of("Mask"))) continue;
    const bpc = num(d.get(PDFName.of("BitsPerComponent")));
    const width = num(d.get(PDFName.of("Width")));
    const height = num(d.get(PDFName.of("Height")));
    if ((bpc !== null && bpc !== 8) || !width || !height) continue;
    out.push({ ref, stream: obj, width, height });
  }
  return out;
}

function replace(doc: PDFDocument, img: Img, r: Recoded) {
  const nd = doc.context.obj({
    Type: "XObject",
    Subtype: "Image",
    Width: r.width,
    Height: r.height,
    ColorSpace: "DeviceRGB",
    BitsPerComponent: 8,
    Filter: "DCTDecode",
    Length: r.bytes.length,
  });
  const smask = img.stream.dict.get(PDFName.of("SMask"));
  if (smask) nd.set(PDFName.of("SMask"), smask);
  doc.context.assign(img.ref, PDFRawStream.of(nd, r.bytes));
}

const sizeOf = (imgs: Img[]) => imgs.reduce((n, i) => n + i.stream.contents.length, 0);

/** Muestra repartida a lo largo del documento, para estimar el nivel sin recomprimir todo cinco veces. */
function sample(imgs: Img[], n: number): Img[] {
  if (imgs.length <= n) return imgs;
  return Array.from({ length: n }, (_, i) => imgs[Math.floor((i * imgs.length) / n)]);
}

/**
 * Devuelve el PDF achicado a `goalBytes` o menos (y si hizo falta bajar la resolución), o null si ni en el último nivel entra.
 * Sin imágenes recomprimibles devuelve null (no hay nada que ganar).
 */
export async function recompressPdf(
  data: Uint8Array,
  goalBytes: number,
  recode: Recode,
  onProgress?: (fraction: number) => void,
): Promise<PdfResult | null> {
  const first = await PDFDocument.load(data, { updateMetadata: false });
  const imgs = collectImages(first);
  if (imgs.length === 0) return null;

  const total = sizeOf(imgs);
  const rest = data.byteLength - total; // lo que no son imágenes: se mantiene
  const needRatio = (goalBytes - rest) / total;

  // Nivel de partida: el primero cuya muestra ya logra la proporción necesaria (con un margen).
  let start = PDF_LEVELS.length - 1;
  if (needRatio > 0) {
    const probe = sample(imgs, 6);
    const probeOld = sizeOf(probe);
    for (let l = 0; l < PDF_LEVELS.length; l++) {
      let probeNew = 0;
      for (const im of probe) {
        const r = await recode(im.stream.contents, im.width, im.height, PDF_LEVELS[l].maxSide, PDF_LEVELS[l].q);
        probeNew += r ? Math.min(r.bytes.length, im.stream.contents.length) : im.stream.contents.length;
      }
      if (probeNew / probeOld <= needRatio * 0.93) {
        start = l;
        break;
      }
    }
  }

  for (let l = start; l < PDF_LEVELS.length; l++) {
    const doc = await PDFDocument.load(data, { updateMetadata: false });
    const list = collectImages(doc);
    const { q, maxSide } = PDF_LEVELS[l];
    for (let i = 0; i < list.length; i++) {
      const im = list[i];
      const r = await recode(im.stream.contents, im.width, im.height, maxSide, q);
      if (r && r.bytes.length > 0 && r.bytes.length < im.stream.contents.length) replace(doc, im, r);
      onProgress?.(((l - start) + (i + 1) / list.length) / (PDF_LEVELS.length - start));
    }
    const out = await doc.save({ useObjectStreams: true });
    if (out.byteLength <= goalBytes) return { bytes: out, lossy: !!PDF_LEVELS[l].lossy };
  }
  return null;
}

/** Recodificación con Canvas (navegador): decodifica el JPEG, lo achica a `maxSide` y lo vuelve a codificar. */
export const browserRecode: Recode = async (jpeg, width, height, maxSide, quality) => {
  const bmp = await createImageBitmap(new Blob([jpeg as BlobPart], { type: "image/jpeg" }), { imageOrientation: "none" });
  try {
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", quality));
    if (!blob) return null;
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: w, height: h };
  } finally {
    bmp.close();
  }
};
