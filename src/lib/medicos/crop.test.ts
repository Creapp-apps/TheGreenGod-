import { describe, expect, test } from "vitest";
import { cropRect, initials } from "./crop";

describe("cropRect", () => {
  test("zoom 1 centra el lado menor", () => {
    expect(cropRect({ w: 1000, h: 500 }, { zoom: 1, offsetX: 0, offsetY: 0 })).toEqual({
      sx: 250,
      sy: 0,
      sSize: 500,
    });
  });
  test("zoom 2 reduce a la mitad el área fuente", () => {
    const r = cropRect({ w: 1000, h: 500 }, { zoom: 2, offsetX: 0, offsetY: 0 });
    expect(r.sSize).toBe(250);
    expect(r).toMatchObject({ sx: 375, sy: 125 });
  });
  test("el offset se limita a los bordes de la imagen", () => {
    const r = cropRect({ w: 1000, h: 500 }, { zoom: 2, offsetX: 99999, offsetY: -99999 });
    expect(r.sx + r.sSize).toBeLessThanOrEqual(1000);
    expect(r.sy).toBe(0);
  });
});

describe("initials", () => {
  test("toma dos iniciales", () => expect(initials("Dra. Ana Paz")).toBe("DA"));
  test("vacío → ?", () => expect(initials("  ")).toBe("?"));
});
