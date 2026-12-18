import { describe, expect, test } from "vitest";
import { isMobileRequest } from "./mobile-device";

const h = (o: Record<string, string>) => new Headers(o);

describe("isMobileRequest", () => {
  test("celulares y tablets por user agent (iPhone, iPad, Android)", () => {
    expect(isMobileRequest(h({ "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1" }))).toBe(true);
    expect(isMobileRequest(h({ "user-agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36" }))).toBe(true);
    expect(isMobileRequest(h({ "user-agent": "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15" }))).toBe(true);
  });
  test("Client Hints: sec-ch-ua-mobile ?1", () => {
    expect(isMobileRequest(h({ "sec-ch-ua-mobile": "?1", "user-agent": "x" }))).toBe(true);
  });
  test("computadora de escritorio: no", () => {
    expect(isMobileRequest(h({ "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0 Safari/537.36", "sec-ch-ua-mobile": "?0" }))).toBe(false);
    expect(isMobileRequest(h({ "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0" }))).toBe(false);
  });
  test("sin user agent: no se asume celular (se mantiene la seguridad)", () => {
    expect(isMobileRequest(h({}))).toBe(false);
  });
});
