import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { PDF_LEVELS, recompressPdf, type Recode } from "./pdf-recompress";

/** PDF con N páginas, cada una con una «imagen» JPEG falsa de `imgBytes` bytes (alcanza para la lógica: no se decodifica). */
async function makePdf(n: number, imgBytes: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < n; i++) {
    const page = doc.addPage([600, 800]);
    const ref = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({ Type: "XObject", Subtype: "Image", Width: 1000, Height: 1200, ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "DCTDecode", Length: imgBytes }),
        new Uint8Array(imgBytes).fill(i + 1),
      ),
    );
    page.node.set(PDFName.of("Resources"), doc.context.obj({ XObject: { Im0: ref } }));
  }
  return doc.save({ useObjectStreams: false });
}

/** Recodificación falsa: el peso resultante es proporcional a la calidad y al área. */
const fakeRecode: Recode & { calls: number } = Object.assign(
  async (jpeg: Uint8Array, w: number, h: number, maxSide: number, q: number) => {
    fakeRecode.calls++;
    const s = Math.min(1, maxSide / Math.max(w, h));
    return { bytes: new Uint8Array(Math.round(jpeg.length * q * s * s * 0.5)).fill(7), width: Math.round(w * s), height: Math.round(h * s) };
  },
  { calls: 0 },
);

describe("recompressPdf", () => {
  it("achica un PDF de escaneos hasta el objetivo", async () => {
    const pdf = await makePdf(20, 100_000); // ~2 MB
    const out = await recompressPdf(pdf, 1_000_000, fakeRecode);
    expect(out).not.toBeNull();
    expect(out!.bytes.byteLength).toBeLessThanOrEqual(1_000_000);
    expect(out!.lossy).toBe(false);
    const re = await PDFDocument.load(out!.bytes);
    expect(re.getPageCount()).toBe(20); // las páginas no se tocan
  });

  it("usa el nivel más alto que alcanza (no degrada de más)", async () => {
    const pdf = await makePdf(20, 100_000);
    // Con un objetivo holgado alcanza el primer nivel: no pasa a los de menor calidad.
    const seen = new Set<number>();
    const spy: Recode = async (j, w, h, m, q) => (seen.add(q), fakeRecode(j, w, h, m, q));
    await recompressPdf(pdf, 1_800_000, spy);
    expect(seen.has(PDF_LEVELS[0].q)).toBe(true);
    expect(seen.has(PDF_LEVELS[PDF_LEVELS.length - 1].q)).toBe(false);
  });

  it("último recurso: baja la resolución solo si la calidad no alcanza, y lo avisa", async () => {
    const pdf = await makePdf(20, 100_000);
    // Objetivo tan chico que solo entra en los niveles con resolución reducida.
    const out = await recompressPdf(pdf, 300_000, fakeRecode);
    expect(out?.lossy).toBe(true);
  });

  it("si ni en el nivel más bajo entra: null", async () => {
    const pdf = await makePdf(10, 100_000);
    expect(await recompressPdf(pdf, 1_000, fakeRecode)).toBeNull();
  });

  it("sin imágenes recomprimibles: null", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    expect(await recompressPdf(await doc.save(), 10, fakeRecode)).toBeNull();
  });

  it("no reemplaza una imagen si la nueva no es más chica", async () => {
    const pdf = await makePdf(3, 1_000);
    const bigger: Recode = async () => ({ bytes: new Uint8Array(5_000), width: 1, height: 1 });
    expect(await recompressPdf(pdf, 100, bigger)).toBeNull();
  });
});
