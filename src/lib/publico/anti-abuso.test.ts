import { afterEach, describe, expect, it, vi } from "vitest";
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

  describe("aviso de pepper en producción", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      vi.resetModules();
    });

    it("avisa una sola vez si falta RATE_LIMIT_PEPPER en producción", async () => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("RATE_LIMIT_PEPPER", "");
      vi.resetModules();
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const mod = await import("./anti-abuso");
      mod.hashId("a");
      mod.hashId("b");
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it("no avisa si el pepper está seteado en producción", async () => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("RATE_LIMIT_PEPPER", "secreto");
      vi.resetModules();
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const mod = await import("./anti-abuso");
      mod.hashId("a");
      expect(warn).not.toHaveBeenCalled();
    });
  });
});
