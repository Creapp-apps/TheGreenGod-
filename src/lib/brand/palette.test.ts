import { describe, expect, test } from "vitest";
import {
  contrastRatio,
  derivePalette,
  fixPalette,
  isHex,
  onPrimaryRatio,
  validatePalette,
  type BrandPalette,
} from "./palette";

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

describe("contrastRatio", () => {
  test("blanco/negro ≈ 21 y es simétrico", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 1);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
  });
  test("mismo color = 1", () => {
    expect(contrastRatio("#123456", "#123456")).toBeCloseTo(1, 5);
  });
  test("par de globals.css >= 12", () => {
    expect(contrastRatio("#eaf4ec", "#0f2a1e")).toBeGreaterThanOrEqual(12);
  });
  test("acepta mayúsculas", () => {
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 1);
  });
  test("lanza con colores inválidos", () => {
    expect(() => contrastRatio("red", "#000000")).toThrow();
    expect(() => contrastRatio("#fff", "#000000")).toThrow();
  });
});

describe("isHex", () => {
  test("válidos", () => {
    expect(isHex("#AbC123")).toBe(true);
    expect(isHex("#000000")).toBe(true);
  });
  test("inválidos", () => {
    for (const s of ["red", "#abc", "#abcdef;}", "", "abcdef", "#abcdeg", " #abcdef", "#abcdef\n"])
      expect(isHex(s)).toBe(false);
  });
});

describe("validatePalette", () => {
  test("la paleta de TGG pasa", () => {
    expect(validatePalette(TGG)).toEqual([]);
  });
  test("onNight gris oscuro sobre night: un problema", () => {
    const issues = validatePalette({ ...TGG, onNight: "#1a1a1a" });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ pair: "onNight/night", min: 4.5 });
    expect(issues[0].ratio).toBeLessThan(4.5);
  });
  test("detecta white/primary y accent/night", () => {
    const issues = validatePalette({ ...TGG, primary: "#808080", accent: "#0f3a2e" });
    expect(issues.map((i) => i.pair).sort()).toEqual(["accent/night", "white/primary"]);
  });
  test("límite: exactamente sobre 4.5 pasa, justo debajo falla", () => {
    // gris sobre blanco: #767676 = 4.54, #777777 = 4.48 (white/primary)
    expect(validatePalette({ ...TGG, primary: "#767676" })).toEqual([]);
    expect(validatePalette({ ...TGG, primary: "#777777" }).map((i) => i.pair)).toEqual(["white/primary"]);
  });
  test("blanco sobre negro y negro sobre negro", () => {
    expect(validatePalette({ ...TGG, night: "#000000", onNight: "#ffffff", accent: "#ffffff" })).toEqual([]);
    expect(validatePalette({ ...TGG, night: "#000000", onNight: "#000000" }).map((i) => i.pair)).toContain("onNight/night");
  });
});

describe("fixPalette", () => {
  const bad = { ...TGG, onNight: "#1a1a1a", night: "#0f2a1e" };
  test("corrige onNight sin tocar night", () => {
    const fixed = fixPalette(bad);
    expect(validatePalette(fixed)).toEqual([]);
    expect(fixed.night).toBe("#0f2a1e");
    expect(fixed.onNight).not.toBe("#1a1a1a");
  });
  test("no muta la entrada y es idempotente", () => {
    const copy = { ...bad };
    const fixed = fixPalette(bad);
    expect(bad).toEqual(copy);
    expect(fixPalette(fixed)).toEqual(fixed);
  });
  test("paleta válida queda igual", () => {
    expect(fixPalette(TGG)).toEqual(TGG);
  });
  test("night claro: oscurece el primer plano", () => {
    const fixed = fixPalette({ ...TGG, night: "#f0f0f0", onNight: "#e0e0e0", accent: "#f0f0f0" });
    expect(fixed.night).toBe("#f0f0f0");
    expect(validatePalette(fixed)).toEqual([]);
  });
  test("white/primary: si ni el blanco ni el texto real llegan a 4.5, oscurece primary", () => {
    const fixed = fixPalette({ ...TGG, primary: "#808080" });
    expect(validatePalette(fixed)).toEqual([]);
    expect(fixed.primary).not.toBe("#808080");
    expect(fixed.night).toBe(TGG.night);
  });
  test("fixPalette evalúa el contraste del texto sobre primary contra el color de texto real, no solo blanco", () => {
    // amarillo: blanco no llega (1.07) pero el texto oscuro (ink) sí (~14): una ONG con primary claro sigue válida
    const light = { ...TGG, primary: "#ffff00" };
    expect(validatePalette(light)).toEqual([]);
    expect(fixPalette(light).primary).toBe("#ffff00");
    expect(onPrimaryRatio("#ffff00", TGG.ink)).toBeGreaterThan(4.5);
    // con un ink claro (poco contraste con el amarillo) vuelve a corregirse
    const lightInk = { ...TGG, primary: "#ffff00", ink: "#e8e8a0" };
    expect(validatePalette(lightInk).map((i) => i.pair)).toContain("white/primary");
    expect(validatePalette(fixPalette(lightInk))).toEqual([]);
  });
  test("accent/night corrige accent", () => {
    const fixed = fixPalette({ ...TGG, accent: "#0f3a2e" });
    expect(validatePalette(fixed)).toEqual([]);
  });
});

describe("derivePalette", () => {
  test("night de un primary gris o negro no es rojizo (s = 0 se conserva)", () => {
    for (const c of ["#777777", "#000000", "#808080"]) {
      const p = derivePalette(c);
      for (const k of ["night", "onNight", "onNightDim", "line", "mist", "ink", "muted", "tint", "primaryDark"] as const) {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(p[k].slice(i, i + 2), 16));
        expect(Math.max(r, g, b) - Math.min(r, g, b), `${c} ${k} ${p[k]}`).toBeLessThanOrEqual(1);
      }
    }
    // un primary con matiz sigue teñido
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(derivePalette("#0a8a66").night.slice(i, i + 2), 16));
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeGreaterThan(3);
  });

  test.each(["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#777777", "#0a8a66"])(
    "derivePalette(%s) pasa el contraste",
    (c) => {
      const p = derivePalette(c);
      expect(validatePalette(p)).toEqual([]);
      for (const v of Object.values(p)) expect(isHex(v)).toBe(true);
    },
  );
  test.each(["#ffffff", "#000000", "#FF00FF", "#0A8A66"])("extremos y mayúsculas: %s", (c) => {
    expect(validatePalette(derivePalette(c))).toEqual([]);
    expect(validatePalette(derivePalette(c, "#ffffff"))).toEqual([]);
  });
  test("respeta primary y accent si ya pasan", () => {
    const p = derivePalette("#2c7554", "#12b981");
    expect(p.primary).toBe("#2c7554");
    expect(p.accent).toBe("#12b981");
  });
  test("primary sin contraste con blanco se oscurece (#0a8a66)", () => {
    const p = derivePalette("#0a8a66", "#12b981");
    expect(p.primary).not.toBe("#0a8a66");
    expect(p.accent).toBe("#12b981");
  });
  test("accent propuesto sin contraste se corrige", () => {
    const p = derivePalette("#0a8a66", "#0b2f3b");
    expect(validatePalette(p)).toEqual([]);
    expect(p.accent).not.toBe("#0b2f3b");
  });
  test("lanza con entradas inválidas", () => {
    expect(() => derivePalette("red")).toThrow();
    expect(() => derivePalette("#0a8a66", "#zzzzzz")).toThrow();
  });
});
