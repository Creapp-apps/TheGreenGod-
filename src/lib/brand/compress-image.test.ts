import { describe, expect, test, vi } from "vitest";
import { CompressError, compressLogo, detectLogoType, fitSize, LOGO_TARGETS, type CompressDeps } from "./compress-image";

const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type });
const deps = (w: number, h: number, sizeFor: (width: number, q: number) => number): CompressDeps & { calls: [number, number, string, number][] } => {
  const calls: [number, number, string, number][] = [];
  return {
    calls,
    decode: async () => ({ width: w, height: h, source: null, close: vi.fn() }),
    encode: async (_i, width, height, type, q) => {
      calls.push([width, height, type, q]);
      return new Blob([new Uint8Array(sizeFor(width, q))], { type });
    },
  };
};

describe("fitSize", () => {
  test("entra en la caja sin deformar ni agrandar", () => {
    expect(fitSize(2000, 1000, LOGO_TARGETS.og)).toEqual({ width: 1200, height: 600 });
    expect(fitSize(4000, 4000, LOGO_TARGETS.mark)).toEqual({ width: 512, height: 512 });
    expect(fitSize(100, 50, LOGO_TARGETS.favicon)).toEqual({ width: 100, height: 50 });
    expect(fitSize(3000, 600, LOGO_TARGETS.wordmark)).toEqual({ width: 1024, height: 205 });
  });
});

describe("detectLogoType", () => {
  test("acepta PNG/JPEG/WebP, rechaza SVG y usa la extensión si el tipo viene vacío", () => {
    expect(detectLogoType({ type: "image/png", name: "a" })).toBe("image/png");
    expect(detectLogoType({ type: "image/svg+xml", name: "a.svg" })).toBeNull();
    expect(detectLogoType({ type: "", name: "a.JPG" })).toBe("image/jpeg");
    expect(detectLogoType({ type: "", name: "a.svg" })).toBeNull();
  });
});

describe("compressLogo", () => {
  test("tipo no soportado y SVG: error tipo, sin decodificar", async () => {
    const d = deps(10, 10, () => 1);
    const dec = vi.spyOn(d, "decode");
    await expect(compressLogo(file("a.svg", "image/svg+xml"), "mark", 512_000, d)).rejects.toMatchObject({ code: "tipo" });
    await expect(compressLogo(file("a.gif", "image/gif"), "mark", 512_000, d)).rejects.toBeInstanceOf(CompressError);
    expect(dec).not.toHaveBeenCalled();
  });

  test("no se puede decodificar: error decodificar", async () => {
    const d: CompressDeps = { decode: async () => Promise.reject(new Error("x")), encode: async () => null };
    await expect(compressLogo(file("a.png", "image/png"), "mark", 512_000, d)).rejects.toMatchObject({ code: "decodificar" });
  });

  test("ya liviano y dentro de la caja: pasa sin recomprimir", async () => {
    const d = deps(400, 300, () => 1);
    const f = file("a.png", "image/png", 1000);
    expect(await compressLogo(f, "mark", 512_000, d)).toBe(f);
    expect(d.calls).toHaveLength(0);
  });

  test("grande en píxeles: se achica a la caja y PNG sale WebP", async () => {
    const d = deps(2000, 1000, () => 100);
    const out = await compressLogo(file("logo.png", "image/png", 100), "og", 512_000, d);
    expect(d.calls[0]).toEqual([1200, 600, "image/webp", 0.92]);
    expect(out.type).toBe("image/webp");
    expect(out.name).toBe("logo.webp");
  });

  test("JPEG pesado sigue JPEG y baja la calidad hasta entrar", async () => {
    const d = deps(500, 500, (_w, q) => (q > 0.7 ? 900_000 : 400_000));
    const out = await compressLogo(file("f.jpg", "image/jpeg", 2_000_000), "mark", 512_000, d);
    expect(out.type).toBe("image/jpeg");
    expect(out.size).toBe(400_000);
    expect(d.calls.map((c) => c[3])).toEqual([0.92, 0.82, 0.7]);
  });

  test("achica dimensiones si la calidad sola no alcanza", async () => {
    const d = deps(512, 512, (w) => (w > 300 ? 900_000 : 1000));
    const out = await compressLogo(file("a.webp", "image/webp", 2_000_000), "mark", 512_000, d);
    expect(out.size).toBe(1000);
    expect(d.calls.at(-1)![0]).toBeLessThanOrEqual(300);
  });

  test("el bucle termina: si nunca entra, error peso y libera la imagen", async () => {
    const d = deps(512, 512, () => 9_000_000);
    await expect(compressLogo(file("a.png", "image/png", 9_000_000), "mark", 512_000, d)).rejects.toMatchObject({ code: "peso" });
    expect(d.calls.length).toBeLessThanOrEqual(30);
  });
});
