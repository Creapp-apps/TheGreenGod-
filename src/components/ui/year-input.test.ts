import { describe, expect, it } from "vitest";
import { parseYearText, stepYear } from "./year-input";

describe("parseYearText", () => {
  it("un año completo y en rango salta", () => expect(parseYearText("1985", 2026)).toEqual({ text: "1985", year: 1985 }));
  it("incompleto: no salta todavía", () => expect(parseYearText("198", 2026).year).toBeNull());
  it("filtra letras y corta en 4 dígitos", () => expect(parseYearText("19a85x9", 2026)).toEqual({ text: "1985", year: 1985 }));
  it("fuera de rango no salta", () => {
    expect(parseYearText("2099", 2026).year).toBeNull();
    expect(parseYearText("1850", 2026).year).toBeNull();
  });
});

describe("stepYear", () => {
  it("↑/↓ de a un año", () => {
    expect(stepYear("2000", 2000, 1, 2026)).toBe(2001);
    expect(stepYear("2000", 2000, -1, 2026)).toBe(1999);
  });
  it("respeta el tope y el piso", () => {
    expect(stepYear("2026", 2026, 1, 2026)).toBe(2026);
    expect(stepYear("1900", 1900, -1, 2026)).toBe(1900);
  });
  it("con texto inválido parte del año visible", () => expect(stepYear("20", 1990, -1, 2026)).toBe(1989));
});
