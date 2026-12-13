import { describe, expect, test } from "vitest";
import { generateToken, hashToken, parseBearer } from "./token";

describe("token", () => {
  test("generateToken: prefijo, único y su hash coincide", () => {
    const a = generateToken();
    const b = generateToken();
    expect(a.token).toMatch(/^tgg_mcp_[A-Za-z0-9_-]{43}$/);
    expect(a.token).not.toBe(b.token);
    expect(hashToken(a.token)).toBe(a.hash);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
  });
  test("parseBearer acepta el esquema en cualquier caja y recorta espacios", () => {
    const { token } = generateToken();
    expect(parseBearer(`Bearer ${token}`)).toBe(token);
    expect(parseBearer(`bearer ${token}`)).toBe(token);
    expect(parseBearer(`  BEARER ${token}  `)).toBe(token);
  });
  test("parseBearer rechaza lo mal formado", () => {
    const { token } = generateToken();
    expect(parseBearer(null)).toBeNull();
    expect(parseBearer("")).toBeNull();
    expect(parseBearer(`Basic ${token}`)).toBeNull();
    expect(parseBearer(token)).toBeNull();
    expect(parseBearer("Bearer tgg_mcp_corto")).toBeNull();
    expect(parseBearer(`Bearer ${token.slice(0, -1)}!`)).toBeNull();
    expect(parseBearer(`Bearer ${token} extra`)).toBeNull();
  });
});
