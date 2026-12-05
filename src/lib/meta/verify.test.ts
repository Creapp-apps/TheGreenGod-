import crypto from "node:crypto";
import { describe, expect, test } from "vitest";
import { verifySignature } from "./verify";

const SECRET = "test-app-secret";
const BODY = JSON.stringify({ object: "page", entry: [] });
const sig = (secret: string) => "sha256=" + crypto.createHmac("sha256", secret).update(BODY).digest("hex");

describe("verifySignature", () => {
  test("firma válida -> true", () => {
    expect(verifySignature(BODY, sig(SECRET), SECRET)).toBe(true);
  });
  test("con otro secreto -> false", () => {
    expect(verifySignature(BODY, sig(SECRET), "otro-secreto")).toBe(false);
  });
  test("firma incorrecta -> false", () => {
    expect(verifySignature(BODY, "sha256=" + "0".repeat(64), SECRET)).toBe(false);
  });
  test("header null -> false", () => {
    expect(verifySignature(BODY, null, SECRET)).toBe(false);
  });
  test("secreto vacío falla cerrado aunque la firma 'cierre'", () => {
    expect(verifySignature(BODY, sig(""), "")).toBe(false);
  });
});
