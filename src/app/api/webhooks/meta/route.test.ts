import crypto from "node:crypto";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { LEGACY_INTEGRATION_TENANT_ID } from "@/lib/tenant/constants";

vi.mock("server-only", () => ({}));
const handleEvent = vi.hoisted(() => vi.fn());
const getIntegrationSecrets = vi.hoisted(() => vi.fn());
vi.mock("@/lib/meta/receive", () => ({ handleEvent }));
vi.mock("@/lib/integrations/service", () => ({ getIntegrationSecrets }));
const listActiveTenantIds = vi.hoisted(() => vi.fn());
vi.mock("@/lib/platform/tenants", () => ({ listActiveTenantIds }));

import { GET, POST } from "./route";

const SECRET = crypto.randomBytes(8).toString("hex");
const VERIFY = crypto.randomBytes(8).toString("hex");
const conn = {
  row: { tenantId: LEGACY_INTEGRATION_TENANT_ID, provider: "meta", status: "connected", publicIdentifiers: { phone_number_id: "1111" } },
  secrets: { appSecret: SECRET, verifyToken: VERIFY, graphToken: "g" },
};
const waBody = (phone: string) =>
  JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: phone }, messages: [] } }] }] });
const sign = (raw: string, s = SECRET) => "sha256=" + crypto.createHmac("sha256", s).update(raw).digest("hex");
const post = (raw: string, signature: string | null) =>
  new Request("http://x/api/webhooks/meta", { method: "POST", body: raw, headers: signature ? { "x-hub-signature-256": signature } : {} });

beforeEach(() => {
  handleEvent.mockReset().mockResolvedValue(undefined);
  getIntegrationSecrets.mockReset().mockResolvedValue(conn);
  listActiveTenantIds.mockReset().mockResolvedValue([LEGACY_INTEGRATION_TENANT_ID]);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("cuña /api/webhooks/meta", () => {
  test("usa el secreto de la integración de la ONG legada leído de la base", async () => {
    const raw = waBody("1111");
    expect((await POST(post(raw, sign(raw)))).status).toBe(200);
    expect(getIntegrationSecrets).toHaveBeenCalledWith(LEGACY_INTEGRATION_TENANT_ID, "meta");
    expect(handleEvent).toHaveBeenCalledTimes(1);
    expect(handleEvent.mock.calls[0][0]).toBe(LEGACY_INTEGRATION_TENANT_ID);
  });
  test("firma inválida o ausente -> 401 sin procesar", async () => {
    const raw = waBody("1111");
    expect((await POST(post(raw, "sha256=" + "0".repeat(64)))).status).toBe(401);
    expect((await POST(post(raw, null))).status).toBe(401);
    expect((await POST(post(raw, sign(raw, "otro")))).status).toBe(401);
    expect(handleEvent).not.toHaveBeenCalled();
  });
  test("cuenta de Meta ajena: 200 y se descarta", async () => {
    const raw = waBody("9999");
    expect((await POST(post(raw, sign(raw)))).status).toBe(200);
    expect(handleEvent).not.toHaveBeenCalled();
  });
  test("TGG sin integración conectada -> 404 (GET y POST)", async () => {
    getIntegrationSecrets.mockResolvedValue(null);
    expect((await POST(post(waBody("1111"), null))).status).toBe(404);
    expect((await GET(new Request("http://x/?hub.mode=subscribe&hub.verify_token=x&hub.challenge=c"))).status).toBe(404);
    getIntegrationSecrets.mockResolvedValue({ ...conn, row: { ...conn.row, status: "disconnected" } });
    expect((await POST(post(waBody("1111"), null))).status).toBe(404);
  });
  test("ONG legada suspendida -> 404 en GET y POST aunque tenga integración conectada", async () => {
    listActiveTenantIds.mockResolvedValue([]);
    const raw = waBody("1111");
    expect((await POST(post(raw, sign(raw)))).status).toBe(404);
    expect((await GET(new Request(`http://x/?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=c`))).status).toBe(404);
    expect(handleEvent).not.toHaveBeenCalled();
  });
  test("GET con el verify_token de la base -> challenge", async () => {
    const res = await GET(new Request(`http://x/?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=c1`));
    expect(await res.text()).toBe("c1");
  });
});
