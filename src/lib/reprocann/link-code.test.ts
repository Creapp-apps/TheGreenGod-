import { describe, expect, test } from "vitest";
import { isValidLinkCode, normalizeLinkCode } from "./link-code";

describe("normalizeLinkCode", () => {
  test("quita espacios y guiones y pasa a mayúsculas", () => {
    expect(normalizeLinkCode("  ab12 cd34-ef567 ")).toBe("AB12CD34EF567");
  });
});

describe("isValidLinkCode", () => {
  test("acepta exactamente 13 letras o números", () => {
    expect(isValidLinkCode("AB12CD34EF567")).toBe(true);
  });
  test("rechaza largo distinto, símbolos y vacío", () => {
    expect(isValidLinkCode("AB12CD34EF56")).toBe(false);
    expect(isValidLinkCode("AB12CD34EF5678")).toBe(false);
    expect(isValidLinkCode("AB12CD34EF56$")).toBe(false);
    expect(isValidLinkCode("")).toBe(false);
  });
});
