import { describe, expect, it } from "vitest";
import { normalizeEmail } from "./email";

describe("normalizeEmail", () => {
  it("recorta y pasa a minúsculas", () => {
    expect(normalizeEmail("  Ana@Mail.COM ")).toBe("ana@mail.com");
  });
  it("devuelve null si no cumple el formato", () => {
    expect(normalizeEmail("x")).toBeNull();
    expect(normalizeEmail("a b@c.com")).toBeNull();
    expect(normalizeEmail("a@b.c")).toBeNull();
    expect(normalizeEmail("")).toBeNull();
  });
  it("devuelve null si supera 254 caracteres", () => {
    expect(normalizeEmail(`${"a".repeat(250)}@b.com`)).toBeNull();
    expect(normalizeEmail(`${"a".repeat(64)}@b.com`)).toBe(`${"a".repeat(64)}@b.com`);
  });
});
