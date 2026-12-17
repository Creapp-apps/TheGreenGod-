import { describe, expect, it } from "vitest";
import { logoBounds } from "./logo-bounds";

/** RGBA de w×h con un rectángulo opaco (x0..x1, y0..y1 exclusivo) sobre transparente. */
function rgba(w: number, h: number, rect?: [number, number, number, number], alpha = 255): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  if (rect) for (let y = rect[1]; y < rect[3]; y++) for (let x = rect[0]; x < rect[2]; x++) d[(y * w + x) * 4 + 3] = alpha;
  return d;
}

describe("logoBounds", () => {
  it("devuelve el rectángulo visible como fracciones del ancho y el alto", () => {
    expect(logoBounds(rgba(10, 10, [2, 3, 6, 8]), 10, 10)).toEqual({ l: 0.2, t: 0.3, r: 0.6, b: 0.8 });
  });
  it("todo transparente: null (no se puede recortar)", () => {
    expect(logoBounds(rgba(10, 10), 10, 10)).toBeNull();
  });
  it("ignora píxeles casi invisibles (sombras tenues)", () => {
    expect(logoBounds(rgba(10, 10, [0, 0, 10, 10], 8), 10, 10)).toBeNull();
  });
  it("una imagen opaca completa no se recorta", () => {
    expect(logoBounds(rgba(4, 4, [0, 0, 4, 4]), 4, 4)).toEqual({ l: 0, t: 0, r: 1, b: 1 });
  });
  it("datos que no coinciden con el tamaño: null", () => {
    expect(logoBounds(new Uint8ClampedArray(8), 10, 10)).toBeNull();
  });
});
