import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const handleEvent = vi.hoisted(() => vi.fn());
vi.mock("./receive", () => ({ handleEvent }));

const raiseTenantAlert = vi.hoisted(() => vi.fn());
vi.mock("@/lib/platform/alerts", () => ({ raiseTenantAlert }));

import { handleMetaGet, handleMetaPost, toResolvedIntegration, type ResolvedIntegration } from "./webhook";

const rnd = () => crypto.randomBytes(12).toString("hex");
function mk(tenantId: string, phone: string): ResolvedIntegration {
  return {
    tenantId,
    publicIdentifiers: { phone_number_id: phone },
    creds: { appSecret: rnd(), verifyToken: rnd(), graphToken: rnd(), phoneNumberId: phone },
  };
}
const A = mk("11111111-1111-4111-8111-111111111111", "1111");
const B = mk("22222222-2222-4222-8222-222222222222", "2222");

const entry = (phone: string, text = "hola") => ({
  changes: [{ field: "messages", value: { metadata: { phone_number_id: phone }, messages: [{ from: "549", id: "w", type: "text", text: { body: text } }] } }],
});
const body = (...phones: string[]) => JSON.stringify({ object: "whatsapp_business_account", entry: phones.map((p) => entry(p)) });
const sign = (raw: string, secret: string) => "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");
const post = (raw: string, sig: string | null) =>
  new Request("http://x/api/webhooks/meta/k", { method: "POST", body: raw, headers: sig ? { "x-hub-signature-256": sig } : {} });
const get = (token: string | null) =>
  new Request(`http://x/api/webhooks/meta/k?hub.mode=subscribe&hub.challenge=abc123${token ? `&hub.verify_token=${token}` : ""}`);

beforeEach(() => {
  handleEvent.mockReset().mockResolvedValue(undefined);
  raiseTenantAlert.mockReset().mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("handleMetaGet", () => {
  test("verify_token de la ONG -> 200 y challenge", async () => {
    const r = handleMetaGet(get(A.creds.verifyToken), A);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("abc123");
  });
  test("verify_token de otra ONG -> 403", () => {
    expect(handleMetaGet(get(B.creds.verifyToken), A).status).toBe(403);
  });
  test("sin token o modo distinto -> 403", () => {
    expect(handleMetaGet(get(null), A).status).toBe(403);
    expect(handleMetaGet(new Request(`http://x/?hub.mode=other&hub.verify_token=${A.creds.verifyToken}`), A).status).toBe(403);
  });
  test("integración nula -> 404", () => {
    expect(handleMetaGet(get("x"), null).status).toBe(404);
  });
});

describe("handleMetaPost", () => {
  test("integración nula -> 404", async () => {
    expect((await handleMetaPost(post(body("1111"), "sha256=00"), null)).status).toBe(404);
  });
  test("webhook con cuerpo de 5 MB responde 413 sin firmar (ni parsear, ni alertar)", async () => {
    const raw = "x".repeat(5 * 1024 * 1024);
    const r = await handleMetaPost(post(raw, sign(raw, A.creds.appSecret)), A);
    expect(r.status).toBe(413);
    expect(handleEvent).not.toHaveBeenCalled();
    expect(raiseTenantAlert).not.toHaveBeenCalled();
    // aunque la firma sea inválida: el tope va primero
    expect((await handleMetaPost(post(raw, "sha256=00"), A)).status).toBe(413);
    // un lote legítimo de 3 MB pasa el tope: firma inválida -> 401 (no 413)
    expect((await handleMetaPost(post("y".repeat(3 * 1024 * 1024), "sha256=00"), A)).status).toBe(401);
  });
  test("cuerpo de 3 MB con firma válida se procesa (200)", async () => {
    const pad = "z".repeat(3 * 1024 * 1024);
    const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [entry("1111", pad)] });
    const r = await handleMetaPost(post(raw, sign(raw, A.creds.appSecret)), A);
    expect(r.status).toBe(200);
    expect(handleEvent).toHaveBeenCalledTimes(1);
  });
  test("firma de A sobre la URL de B -> 401", async () => {
    const raw = body("2222");
    expect((await handleMetaPost(post(raw, sign(raw, A.creds.appSecret)), B)).status).toBe(401);
    expect(handleEvent).not.toHaveBeenCalled();
  });
  test("sin cabecera -> 401", async () => {
    expect((await handleMetaPost(post(body("1111"), null), A)).status).toBe(401);
  });
  test("la firma se valida antes del parseo: cuerpo inválido con firma inválida -> 401, no 400", async () => {
    expect((await handleMetaPost(post("{no json", "sha256=" + "0".repeat(64)), A)).status).toBe(401);
  });
  test("cuerpo inválido con firma válida -> 400", async () => {
    const raw = "{no json";
    expect((await handleMetaPost(post(raw, sign(raw, A.creds.appSecret)), A)).status).toBe(400);
  });
  test("phone_number_id de B a la URL de A con firma válida de A -> 200, sin procesar, log sin PII", async () => {
    const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [entry("2222", "texto-secreto-del-paciente")] });
    const res = await handleMetaPost(post(raw, sign(raw, A.creds.appSecret)), A);
    expect(res.status).toBe(200);
    expect(handleEvent).not.toHaveBeenCalled();
    const logged = (console.error as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));
    expect(logged).toHaveLength(1);
    expect(JSON.parse(logged[0])).toEqual({ event: "webhook_identifier_mismatch", tenant_id: A.tenantId, object: "whatsapp_business_account" });
    expect(logged[0]).not.toContain("texto-secreto");
    expect(logged[0]).not.toContain("2222");
    // alerta crítica de ESA ONG, con meta sin PII (ni teléfonos ni texto)
    expect(raiseTenantAlert).toHaveBeenCalledTimes(1);
    expect(raiseTenantAlert).toHaveBeenCalledWith({ kind: "webhook_identifier_mismatch", severity: "critical", tenantId: A.tenantId, meta: { object: "whatsapp_business_account" } });
    expect(JSON.stringify(raiseTenantAlert.mock.calls)).not.toMatch(/2222|texto-secreto/);
  });
  test("firma inválida: 401 y alerta warning de la ONG (sin datos del request)", async () => {
    const raw = body("1111");
    expect((await handleMetaPost(post(raw, "sha256=" + "0".repeat(64)), A)).status).toBe(401);
    expect(raiseTenantAlert).toHaveBeenCalledWith({ kind: "webhook_invalid_signature", severity: "warning", tenantId: A.tenantId });
    expect(handleEvent).not.toHaveBeenCalled();
  });
  test("dos entry (uno de A, otro de B) -> descartado entero", async () => {
    const raw = body("1111", "2222");
    const res = await handleMetaPost(post(raw, sign(raw, A.creds.appSecret)), A);
    expect(res.status).toBe(200);
    expect(handleEvent).not.toHaveBeenCalled();
  });
  test("payload válido de A -> handleEvent(A.tenantId, credsA, payload) una vez", async () => {
    const raw = body("1111");
    const res = await handleMetaPost(post(raw, sign(raw, A.creds.appSecret)), A);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true });
    expect(handleEvent).toHaveBeenCalledTimes(1);
    expect(handleEvent).toHaveBeenCalledWith(A.tenantId, A.creds, JSON.parse(raw));
  });
  test("handleEvent lanza -> igualmente 200, sin loguear el payload", async () => {
    handleEvent.mockRejectedValue(new Error("boom"));
    const raw = body("1111");
    expect((await handleMetaPost(post(raw, sign(raw, A.creds.appSecret)), A)).status).toBe(200);
  });
});

describe("toResolvedIntegration", () => {
  const row = (over: object = {}) => ({
    tenantId: A.tenantId, provider: "meta", status: "connected", publicIdentifiers: { phone_number_id: "1111" }, ...over,
  }) as never;
  const secrets = { appSecret: "a", verifyToken: "v", graphToken: "g" };
  test("conectada con los tres secretos -> resuelve", () => {
    expect(toResolvedIntegration({ row: row(), secrets })?.creds.phoneNumberId).toBe("1111");
  });
  test("nula, desconectada, de otro proveedor o con secretos faltantes -> null", () => {
    expect(toResolvedIntegration(null)).toBeNull();
    expect(toResolvedIntegration({ row: row({ status: "disconnected" }), secrets })).toBeNull();
    expect(toResolvedIntegration({ row: row({ provider: "mercadopago" }), secrets })).toBeNull();
    expect(toResolvedIntegration({ row: row(), secrets: { appSecret: "a" } })).toBeNull();
  });
});
