import { describe, expect, it } from "vitest";
import { checkHoneypot, hashId, isRateLimited } from "./anti-abuso";

describe("checkHoneypot", () => {
  it("vacío no es bot", () => {
    expect(checkHoneypot("")).toBe(false);
    expect(checkHoneypot(null)).toBe(false);
    expect(checkHoneypot(undefined)).toBe(false);
  });
  it("relleno es bot", () => expect(checkHoneypot("x")).toBe(true));
});

describe("isRateLimited", () => {
  it("compara contra el límite", () => {
    expect(isRateLimited(3, 3)).toBe(true);
    expect(isRateLimited(1, 3)).toBe(false);
  });
});

describe("hashId", () => {
  it("es estable y distinto del original", () => {
    expect(hashId("abc")).toBe(hashId("abc"));
    expect(hashId("abc")).not.toBe("abc");
  });
});
