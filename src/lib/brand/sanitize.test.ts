import { describe, expect, test } from "vitest";
import { sanitizeMetaText, stripControlAndBidi } from "./sanitize";

describe("stripControlAndBidi", () => {
  test("quita control, bidi y ancho cero sin dejar espacios", () => {
    expect(stripControlAndBidi("ONG‮AB‬​c\u0000d⁦x⁩\r\n\t\u007f")).toBe("ONGABcdx");
    expect(stripControlAndBidi("Fundación Ñandú 🌿")).toBe("Fundación Ñandú 🌿");
  });
  test("no-string → vacío", () => {
    expect(stripControlAndBidi(undefined as unknown as string)).toBe("");
  });
  test("sanitizeMetaText sigue reemplazando por espacio (otro contrato)", () => {
    expect(sanitizeMetaText("a‮b", 20)).toBe("a b");
  });
});
