import { describe, expect, it } from "vitest";
import { hashToken, newToken, tokenExpiry } from "./tokens";

describe("tokens", () => {
  it("newToken: 43 chars base64url y hash SHA-256 hex coherente", () => {
    const { token, hash } = newToken();
    expect(token).toHaveLength(43);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).toBe(hash);
  });
  it("dos tokens nunca son iguales", () => {
    expect(newToken().token).not.toBe(newToken().token);
  });
  it("tokenExpiry: invite +24 h, reset +1 h", () => {
    const d = new Date("2026-12-04T10:00:00Z");
    expect(tokenExpiry("invite", d).getTime() - d.getTime()).toBe(24 * 3600_000);
    expect(tokenExpiry("reset", d).getTime() - d.getTime()).toBe(3600_000);
  });
});
