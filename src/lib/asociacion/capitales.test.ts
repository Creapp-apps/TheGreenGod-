import { describe, expect, test } from "vitest";
import { capitalDeProvincia } from "./capitales";

describe("capitalDeProvincia", () => {
  test.each([
    ["Buenos aires", "Buenos Aires"],
    ["CABA", "Buenos Aires"],
    ["Santa Fe", "Santa Fe"],
    ["  córdoba ", "Córdoba"],
    ["Tucuman", "San Miguel de Tucumán"],
    ["Río Negro", "Viedma"],
    ["Provincia de Buenos Aires", "La Plata"],
  ])("%s → %s", (p, c) => expect(capitalDeProvincia(p)).toBe(c));
  test("desconocida → null", () => expect(capitalDeProvincia("Narnia")).toBeNull());
});
