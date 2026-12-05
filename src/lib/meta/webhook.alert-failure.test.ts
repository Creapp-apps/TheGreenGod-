import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const handleEvent = vi.hoisted(() => vi.fn());
vi.mock("./receive", () => ({ handleEvent }));
// Base de alertas caída: raiseAlert (real) falla. El webhook no debe enterarse.
vi.mock("@/lib/platform/db", () => ({
  createPlatformClient: () => {
    throw new Error("connection refused postgres://user:CLAVE-SECRETA@host/db");
  },
}));

import { handleMetaPost, type ResolvedIntegration } from "./webhook";

const secret = crypto.randomBytes(12).toString("hex");
const A: ResolvedIntegration = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  publicIdentifiers: { phone_number_id: "1111" },
  creds: { appSecret: secret, verifyToken: "v", graphToken: "g", phoneNumberId: "1111" },
};
const post = (raw: string, sig: string) => new Request("http://x/api/webhooks/meta/k", { method: "POST", body: raw, headers: { "x-hub-signature-256": sig } });
const sign = (raw: string) => "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe("webhook con la base de alertas caída", () => {
  test("identificador ajeno: igual 200, sin procesar, y el error se registra sin secretos", async () => {
    const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { metadata: { phone_number_id: "9999" } } }] }] });
    const res = await handleMetaPost(post(raw, sign(raw)), A);
    expect(res.status).toBe(200);
    expect(handleEvent).not.toHaveBeenCalled();
    expect(JSON.stringify((console.error as ReturnType<typeof vi.fn>).mock.calls)).not.toContain("CLAVE-SECRETA");
  });

  test("firma inválida: igual 401", async () => {
    const res = await handleMetaPost(post("{}", "sha256=" + "0".repeat(64)), A);
    expect(res.status).toBe(401);
  });
});
