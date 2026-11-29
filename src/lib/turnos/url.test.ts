import { describe, expect, it } from "vitest";
import { isSafeHttpUrl } from "./url";

describe("isSafeHttpUrl", () => {
  it("rechaza schemes peligrosos y basura", () => {
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,x")).toBe(false);
    expect(isSafeHttpUrl("no es url")).toBe(false);
    expect(isSafeHttpUrl("")).toBe(false);
  });
  it("acepta http y https", () => {
    expect(isSafeHttpUrl("https://meet.google.com/abc")).toBe(true);
    expect(isSafeHttpUrl("http://example.com")).toBe(true);
  });
});
