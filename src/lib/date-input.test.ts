import { describe, expect, it } from "vitest";
import { maskDate, parseDmy } from "./date-input";

describe("maskDate", () => {
  it("pone las barras solas", () => {
    expect(maskDate("1")).toBe("1");
    expect(maskDate("150")).toBe("15/0");
    expect(maskDate("15031985")).toBe("15/03/1985");
  });
  it("filtra letras, acepta pegar con barras y corta en 8 dígitos", () => {
    expect(maskDate("15/03/1985")).toBe("15/03/1985");
    expect(maskDate("15a03-1985999")).toBe("15/03/1985");
  });
});

describe("parseDmy", () => {
  it("fecha válida", () => expect(parseDmy("15/03/1985")).toEqual({ y: 1985, m: 2, d: 15 }));
  it("incompleta, inexistente o fuera de rango: null", () => {
    expect(parseDmy("15/03/198")).toBeNull();
    expect(parseDmy("31/02/1990")).toBeNull();
    expect(parseDmy("00/01/1990")).toBeNull();
    expect(parseDmy("10/13/1990")).toBeNull();
    expect(parseDmy("10/10/1850")).toBeNull();
    expect(parseDmy("10/10/2030", 2026)).toBeNull();
  });
  it("29/02 solo en bisiesto", () => {
    expect(parseDmy("29/02/2000")).not.toBeNull();
    expect(parseDmy("29/02/1900")).toBeNull();
  });
});
