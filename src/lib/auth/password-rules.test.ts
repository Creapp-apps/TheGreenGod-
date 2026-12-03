import { describe, expect, test } from "vitest";
import { generatePassword, PASSWORD_MIN, validatePassword } from "./password-rules";

describe("validatePassword", () => {
  test("mínimo 10 caracteres", () => {
    expect(PASSWORD_MIN).toBe(10);
    expect(validatePassword("corta123")).toBe("corta");
    expect(validatePassword("unaclavelarga")).toBeNull();
  });
  test("muy larga se rechaza (límite razonable)", () => {
    expect(validatePassword("a".repeat(73))).toBe("larga");
  });
});

describe("generatePassword", () => {
  test("14 caracteres, válida y distinta cada vez", () => {
    const a = generatePassword();
    const b = generatePassword();
    expect(a).toHaveLength(14);
    expect(validatePassword(a)).toBeNull();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9]+$/);
  });
});
