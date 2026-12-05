import { describe, expect, test } from "vitest";
import { brandCssVars, brandStyleCss } from "./css";
import type { BrandPalette } from "./palette";

// Paleta actual de The Green God (los valores fijos de globals.css).
const TGG: BrandPalette = {
  primary: "#2c7554",
  primaryDark: "#174432",
  tint: "#dcebe2",
  accent: "#b8f24a",
  night: "#0f2a1e",
  onNight: "#eaf4ec",
  onNightDim: "#9fc0ab",
  line: "#d3e1d8",
  mist: "#f1f6f3",
  ink: "#14261e",
  muted: "#46594f",
};

describe("brandCssVars", () => {
  test("mapea la paleta y deriva 3 variables (14 claves)", () => {
    const v = brandCssVars(TGG);
    expect(v["--color-pub-night"]).toBe("#0f2a1e");
    expect(v["--color-pub-green-600"]).toBe("#2c7554");
    expect(Object.keys(v)).toHaveLength(14);
    for (const k of ["green-700", "night-2", "line-dark", "lime", "on-night-dim"]) {
      expect(v[`--color-pub-${k}`]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
  test("green-700 es la mezcla 50 % de primary y primaryDark", () => {
    expect(brandCssVars(TGG)["--color-pub-green-700"]).toBe("#225d43");
  });
  test("night-2 y line-dark son más claros que night", () => {
    const v = brandCssVars(TGG);
    expect(v["--color-pub-night-2"] > v["--color-pub-night"]).toBe(true);
    expect(v["--color-pub-line-dark"] > v["--color-pub-night-2"]).toBe(true);
  });
});

describe("brandStyleCss", () => {
  test("solo emite hex en variables --color-pub-*", () => {
    expect(brandStyleCss(TGG)).toMatch(/^:root\{(--color-pub-[a-z0-9-]+:#[0-9a-f]{6};)+\}$/);
  });
  test("lanza si un valor no es hex (inyección)", () => {
    expect(() => brandStyleCss({ ...TGG, accent: "red;}</style><script>" })).toThrow();
  });
});
