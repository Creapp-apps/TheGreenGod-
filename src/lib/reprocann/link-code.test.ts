import { describe, expect, test } from "vitest";
import { isValidLinkCode, normalizeLinkCode } from "./link-code";

describe("normalizeLinkCode", () => {
  test("recorta, quita espacios y pasa a mayúsculas", () => {
    expect(normalizeLinkCode("  ab 12-cd ")).toBe("AB12-CD");
  });
});

describe("isValidLinkCode", () => {
  test("acepta formato razonable", () => {
    expect(isValidLinkCode("AB12-CD")).toBe(true);
  });
  test("rechaza corto, largo, símbolos y vacío", () => {
    expect(isValidLinkCode("A1")).toBe(false);
    expect(isValidLinkCode("A".repeat(21))).toBe(false);
    expect(isValidLinkCode("AB12$CD")).toBe(false);
    expect(isValidLinkCode("")).toBe(false);
  });
});
