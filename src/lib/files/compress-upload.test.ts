import { describe, expect, it } from "vitest";
import { compressForUpload, MIN_LONG_SIDE, UploadCompressError, type UploadDeps } from "./compress-upload";

const MB = 1024 * 1024;
const file = (size: number, type: string, name = "doc.png") => new File([new Uint8Array(size)], name, { type });

/** Fake: el peso del blob depende de calidad y área, así el bucle tiene algo que optimizar. */
function deps(over: Partial<UploadDeps> & { w?: number; h?: number; base?: number } = {}): UploadDeps & { calls: [number, number, string, number][] } {
  const calls: [number, number, string, number][] = [];
  const { w = 4000, h = 3000, base = 40 * MB } = over;
  return {
    calls,
    decode: async () => ({ width: w, height: h, source: null }),
    encode: async (_i, width, height, type, q) => {
      calls.push([width, height, type, q]);
      const size = Math.round(base * q * ((width * height) / (w * h)));
      // Los pesos enormes no se asignan de verdad: alcanza con que informen su tamaño.
      return size > 20 * MB ? ({ size, type } as Blob) : new Blob([new Uint8Array(size)], { type });
    },
    optimizePdf: over.optimizePdf ?? (async () => ({ bytes: new Uint8Array(1) })),
  };
}

describe("compressForUpload", () => {
  it("un archivo que ya entra pasa sin tocar", async () => {
    const f = file(2 * MB, "image/png");
    const r = await compressForUpload(f, 10 * MB, deps());
    expect(r.compressed).toBe(false);
    expect(r.file).toBe(f);
  });

  it("imagen grande: baja calidad sin achicar píxeles mientras alcance", async () => {
    const d = deps({ base: 12 * MB });
    const r = await compressForUpload(file(15 * MB, "image/jpeg", "foto.jpeg"), 10 * MB, d);
    expect(r.compressed).toBe(true);
    expect(r.file.size).toBeLessThanOrEqual(10 * MB);
    expect(r.file.name).toBe("foto.jpg");
    expect(r.file.type).toBe("image/jpeg");
    expect(d.calls.every(([w, h]) => w === 4000 && h === 3000)).toBe(true);
  });

  it("PNG sale como WebP", async () => {
    const r = await compressForUpload(file(15 * MB, "image/png", "dni.png"), 10 * MB, deps({ base: 12 * MB }));
    expect(r.file.type).toBe("image/webp");
    expect(r.file.name).toBe("dni.webp");
  });

  it("si la calidad sola no alcanza, achica píxeles pero nunca pasa del lado largo mínimo", async () => {
    const d = deps({ base: 60 * MB });
    const r = await compressForUpload(file(90 * MB, "image/jpeg"), 10 * MB, d);
    expect(r.file.size).toBeLessThanOrEqual(10 * MB);
    expect(Math.max(...d.calls.map(([w, h]) => Math.max(w, h)).slice(-1))).toBeGreaterThanOrEqual(MIN_LONG_SIDE);
  });

  it("imagen imposible de achicar sin ilegibilidad: error claro", async () => {
    await expect(compressForUpload(file(90 * MB, "image/jpeg"), 10 * MB, deps({ base: 4000 * MB }))).rejects.toMatchObject({ code: "peso_imagen" });
  });

  it("PDF: reescritura sin pérdida si alcanza", async () => {
    const r = await compressForUpload(file(11 * MB, "application/pdf", "estatuto.pdf"), 10 * MB, deps({ optimizePdf: async () => ({ bytes: new Uint8Array(8 * MB), lossy: true }) }));
    expect(r.compressed).toBe(true);
    expect(r.file.type).toBe("application/pdf");
    expect(r.file.name).toBe("estatuto.pdf");
    expect(r.reduced).toBe(true);
  });

  it("PDF que sigue pesado: error claro, sin tocar calidad", async () => {
    const e = await compressForUpload(file(30 * MB, "application/pdf"), 10 * MB, deps({ optimizePdf: async () => ({ bytes: new Uint8Array(25 * MB) }) })).catch((x) => x);
    expect(e).toBeInstanceOf(UploadCompressError);
    expect(e.code).toBe("peso_pdf");
  });

  it("PDF ilegible: error de lectura", async () => {
    await expect(compressForUpload(file(30 * MB, "application/pdf"), 10 * MB, deps({ optimizePdf: async () => { throw new Error("x"); } }))).rejects.toMatchObject({ code: "decodificar" });
  });
});
