import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { LEGACY_INTEGRATION_TENANT_ID } from "@/lib/tenant/constants";

vi.mock("server-only", () => ({}));
const handleEvent = vi.hoisted(() => vi.fn());
vi.mock("@/lib/meta/receive", () => ({ handleEvent }));

const SECRET = "test-app-secret";
const waBody = (phone: string) =>
  JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: phone }, messages: [] } }] }] });
const sign = (raw: string) => "sha256=" + crypto.createHmac("sha256", SECRET).update(raw).digest("hex");
const post = (raw: string, signature: string | null) =>
  new Request("http://x/api/webhooks/meta", { method: "POST", body: raw, headers: signature ? { "x-hub-signature-256": signature } : {} });

// config.ts lee las variables al importar: stub + import dinámico de la ruta.
async function load() {
  vi.resetModules();
  vi.doMock("@/lib/meta/receive", () => ({ handleEvent }));
  return import("./route");
}

describe("POST /api/webhooks/meta", () => {
  beforeEach(() => {
    handleEvent.mockReset().mockResolvedValue(undefined);
    vi.stubEnv("META_APP_SECRET", SECRET);
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "1111");
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  test("firma inválida o ausente -> 401 sin procesar nada", async () => {
    const { POST } = await load();
    const raw = waBody("1111");
    expect((await POST(post(raw, "sha256=" + "0".repeat(64)))).status).toBe(401);
    expect((await POST(post(raw, null))).status).toBe(401);
    expect(handleEvent).not.toHaveBeenCalled();
  });

  test("sin META_APP_SECRET falla cerrado: 401 aunque la firma 'cierre' con un secreto vacío", async () => {
    vi.stubEnv("META_APP_SECRET", "");
    const { POST } = await load();
    const raw = waBody("1111");
    const sig = "sha256=" + crypto.createHmac("sha256", "").update(raw).digest("hex");
    expect((await POST(post(raw, sig))).status).toBe(401);
    expect(handleEvent).not.toHaveBeenCalled();
  });

  test("firma válida y cuenta conocida: procesa con la ONG legada", async () => {
    const { POST } = await load();
    const raw = waBody("1111");
    const res = await POST(post(raw, sign(raw)));
    expect(res.status).toBe(200);
    expect(handleEvent).toHaveBeenCalledTimes(1);
    expect(handleEvent.mock.calls[0][0]).toBe(LEGACY_INTEGRATION_TENANT_ID);
  });

  test("firma válida pero phone_number_id desconocido: 200 y se descarta sin escribir ni loguear PII", async () => {
    const { POST } = await load();
    const raw = waBody("9999");
    const res = await POST(post(raw, sign(raw)));
    expect(res.status).toBe(200);
    expect(handleEvent).not.toHaveBeenCalled();
    expect(JSON.stringify((console.warn as ReturnType<typeof vi.fn>).mock.calls)).not.toContain("9999");
  });
});
