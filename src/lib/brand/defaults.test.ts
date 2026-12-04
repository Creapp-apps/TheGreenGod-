import { describe, expect, test } from "vitest";
import { BASE_PALETTE, MIONG_BRAND } from "./defaults";
import { isHex, validatePalette } from "./palette";

describe("defaults", () => {
  test("BASE_PALETTE pasa el contraste y no es la de TGG", () => {
    expect(validatePalette(BASE_PALETTE)).toEqual([]);
    expect(BASE_PALETTE.primary).not.toBe("#2c7554");
    for (const v of Object.values(BASE_PALETTE)) expect(isHex(v)).toBe(true);
  });
  test("MIONG_BRAND", () => {
    expect(MIONG_BRAND.name).toBe("MiONG");
    expect(MIONG_BRAND.gradient).toEqual(["#0f6e80", "#0a8a66"]);
    expect(MIONG_BRAND.accent).toBe("#12b981");
    expect(MIONG_BRAND.ink).toBe("#0b2f3b");
    expect(validatePalette(MIONG_BRAND.palette)).toEqual([]);
  });
});
