import crypto from "node:crypto";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const handleEvent = vi.hoisted(() => vi.fn());
const findByWebhookKey = vi.hoisted(() => vi.fn());
vi.mock("@/lib/meta/receive", () => ({ handleEvent }));
vi.mock("@/lib/integrations/service", () => ({ findByWebhookKey }));

import { GET, POST } from "./route";

const TA = "11111111-1111-4111-8111-111111111111";
const SECRET_A = crypto.randomBytes(8).toString("hex");
const VERIFY_A = crypto.randomBytes(8).toString("hex");
const found = {
  row: { tenantId: TA, provider: "meta", status: "connected", publicIdentifiers: { phone_number_id: "1111" } },
  secrets: { appSecret: SECRET_A, verifyToken: VERIFY_A, graphToken: "g" },
};
const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "1111" }, messages: [] } }] }] });
const sig = "sha256=" + crypto.createHmac("sha256", SECRET_A).update(raw).digest("hex");
const ctx = (k: string) => ({ params: Promise.resolve({ webhookKey: k }) });

beforeEach(() => {
  handleEvent.mockReset().mockResolvedValue(undefined);
  findByWebhookKey.mockReset().mockImplementation(async (k: string) => (k === "key-a" ? found : null));
});

describe("/api/webhooks/meta/[webhookKey]", () => {
  test("GET con verify_token de la ONG -> 200 y challenge", async () => {
    const res = await GET(new Request(`http://x/?hub.mode=subscribe&hub.verify_token=${VERIFY_A}&hub.challenge=zz`), ctx("key-a"));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("zz");
    expect(findByWebhookKey).toHaveBeenCalledWith("key-a");
  });
  test("webhookKey inexistente / ONG suspendida (findByWebhookKey -> null): 404 idéntico en GET y POST", async () => {
    const g = await GET(new Request("http://x/?hub.mode=subscribe&hub.verify_token=x&hub.challenge=zz"), ctx("nope"));
    const p = await POST(new Request("http://x/", { method: "POST", body: raw, headers: { "x-hub-signature-256": sig } }), ctx("nope"));
    expect(g.status).toBe(404);
    expect(p.status).toBe(404);
    expect(await g.text()).toBe(await p.text());
  });
  test("integración de otro proveedor con esa clave -> 404", async () => {
    findByWebhookKey.mockResolvedValue({ ...found, row: { ...found.row, provider: "mercadopago" } });
    expect((await POST(new Request("http://x/", { method: "POST", body: raw, headers: { "x-hub-signature-256": sig } }), ctx("key-a"))).status).toBe(404);
  });
  test("POST firmado por la ONG -> handleEvent con su tenant y credenciales", async () => {
    const res = await POST(new Request("http://x/", { method: "POST", body: raw, headers: { "x-hub-signature-256": sig } }), ctx("key-a"));
    expect(res.status).toBe(200);
    expect(handleEvent).toHaveBeenCalledTimes(1);
    expect(handleEvent.mock.calls[0][0]).toBe(TA);
    expect(handleEvent.mock.calls[0][1]).toMatchObject({ appSecret: SECRET_A, phoneNumberId: "1111" });
  });
  test("POST sin firma -> 401", async () => {
    expect((await POST(new Request("http://x/", { method: "POST", body: raw }), ctx("key-a"))).status).toBe(401);
    expect(handleEvent).not.toHaveBeenCalled();
  });
});
