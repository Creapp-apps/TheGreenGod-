import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { maskSensitive, validatePuente } from "./interpreter";

describe("maskSensitive", () => {
  it("enmascara dni y mail", () => {
    expect(maskSensitive("mi dni es 12345678 y mail a@b.com")).toBe("mi dni es [num] y mail [email]");
  });
  it("enmascara secuencias de 4+ dígitos con separadores", () => {
    expect(maskSensitive("dni 12.345.678")).toBe("dni [num]");
    expect(maskSensitive("tel +54 9 264 555 1234")).toBe("tel [num]");
  });
  it("deja números cortos", () => {
    expect(maskSensitive("opción 2")).toBe("opción 2");
  });
});

describe("validatePuente", () => {
  it("acepta una frase válida", () => {
    const f = "¡Genial que ya tengas tu REPROCANN! Te dejo las opciones 👇";
    expect(validatePuente(f)).toBe(f);
  });
  it.each([
    ["larga", "a".repeat(221)],
    ["3 oraciones", "Hola. Qué tal. Todo bien."],
    ["url", "mirá https://x.com"],
    ["dinero", "cuesta $5000"],
    ["plazo", "en 15 días"],
    ["promesa", "te lo garantizamos"],
    ["legal", "es legal"],
    ["vacío", ""],
  ])("descarta %s", (_n, f) => {
    expect(validatePuente(f)).toBeNull();
  });
  it("descarta si repite el último mensaje del bot", () => {
    expect(validatePuente("¡Hola! Elegí una opción", "hola elegi una OPCION")).toBeNull();
  });
});
