import { describe, expect, test } from "vitest";
import { brandCssVars, brandStyleCss } from "./css";
import { derivePalette, type BrandPalette } from "./palette";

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

// Snapshot de los derivados de TGG (primary #2c7554): si cambia la derivación de la paleta (palette.ts) o la mezcla de css.ts,
// la marca de The Green God cambiaría sin querer. Cualquier cambio acá tiene que ser deliberado.
describe("derivados de TGG", () => {
  test("derivePalette(primary de TGG) y sus variables CSS no cambian", () => {
    expect(derivePalette(TGG.primary)).toMatchInlineSnapshot(`
      {
        "accent": "#69bdd3",
        "ink": "#18261f",
        "line": "#d8e4de",
        "mist": "#f0f5f2",
        "muted": "#485b52",
        "night": "#16221d",
        "onNight": "#ebf4f0",
        "onNightDim": "#a5c0b4",
        "primary": "#2c7554",
        "primaryDark": "#133224",
        "tint": "#e1f4eb",
      }
    `);
    expect(brandCssVars(derivePalette(TGG.primary))).toMatchInlineSnapshot(`
      {
        "--color-pub-green-100": "#e1f4eb",
        "--color-pub-green-600": "#2c7554",
        "--color-pub-green-700": "#20543c",
        "--color-pub-green-800": "#133224",
        "--color-pub-ink": "#18261f",
        "--color-pub-lime": "#69bdd3",
        "--color-pub-line": "#d8e4de",
        "--color-pub-line-dark": "#3a5a4d",
        "--color-pub-mist": "#f0f5f2",
        "--color-pub-muted": "#485b52",
        "--color-pub-night": "#16221d",
        "--color-pub-night-2": "#22352d",
        "--color-pub-on-night": "#ebf4f0",
        "--color-pub-on-night-dim": "#a5c0b4",
      }
    `);
  });
});
