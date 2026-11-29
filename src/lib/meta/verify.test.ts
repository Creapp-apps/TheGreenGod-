import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const SECRET = "test-app-secret";
const BODY = JSON.stringify({ object: "page", entry: [] });
const hmac = crypto.createHmac("sha256", SECRET).update(BODY).digest("hex");

// config.ts lee META_APP_SECRET al importar: stub + import dinámico.
async function load() {
  vi.resetModules();
  return import("./verify");
}

describe("verifySignature", () => {
  beforeEach(() => {
    vi.stubEnv("META_APP_SECRET", SECRET);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test("firma válida -> true", async () => {
    const { verifySignature } = await load();
    expect(verifySignature(BODY, "sha256=" + hmac)).toBe(true);
  });

  test("firma incorrecta -> false", async () => {
    const { verifySignature } = await load();
    expect(verifySignature(BODY, "sha256=" + "0".repeat(64))).toBe(false);
  });

  test("header null -> false", async () => {
    const { verifySignature } = await load();
    expect(verifySignature(BODY, null)).toBe(false);
  });
});
