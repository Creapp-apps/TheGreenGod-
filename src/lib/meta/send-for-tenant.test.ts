import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const getMetaCreds = vi.hoisted(() => vi.fn());
const bumpUsage = vi.hoisted(() => vi.fn());
const peekUsage = vi.hoisted(() => vi.fn());
const markOk = vi.hoisted(() => vi.fn(async () => {}));
const markErr = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/integrations/meta", () => ({ getMetaCreds }));
vi.mock("@/lib/usage/usage", () => ({ bumpUsage, peekUsage }));
vi.mock("@/lib/integrations/service", () => ({ markIntegrationOk: markOk, markIntegrationError: markErr }));

import { sendMessageForTenant, sendTextForTenant } from "./send-for-tenant";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const credsOf = (n: string) => ({ appSecret: "s", verifyToken: "v", graphToken: `tok-${n}`, phoneNumberId: `pn-${n}` });

describe("send-for-tenant", () => {
  beforeEach(() => {
    getMetaCreds.mockReset().mockImplementation(async (t: string) => credsOf(t === A ? "A" : "B"));
    bumpUsage.mockReset().mockResolvedValue({ level: "ok", monthTotal: 1, limit: null });
    peekUsage.mockReset().mockResolvedValue({ level: "ok", monthTotal: 1, limit: null });
    markOk.mockClear();
    markErr.mockClear();
  });

  it("sin integración devuelve integration_missing y no llama a fetch", async () => {
    getMetaCreds.mockResolvedValue(null);
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await sendTextForTenant(A, "whatsapp", "549111", "hola")).toEqual({ ok: false, error: "integration_missing" });
    expect(f).not.toHaveBeenCalled();
    expect(bumpUsage).not.toHaveBeenCalled();
    expect(peekUsage).not.toHaveBeenCalled();
  });

  it("nivel hard devuelve limit_reached y no envía ni suma", async () => {
    peekUsage.mockResolvedValue({ level: "hard", monthTotal: 10, limit: 10 });
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await sendTextForTenant(A, "whatsapp", "549111", "hola")).toEqual({ ok: false, error: "limit_reached" });
    expect(peekUsage).toHaveBeenCalledWith(A, "messages_out");
    expect(bumpUsage).not.toHaveBeenCalled();
    expect(f).not.toHaveBeenCalled();
  });

  it("suma 1 messages_out solo después de un envío exitoso", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: { message: "bad" } }) }));
    await sendTextForTenant(A, "whatsapp", "549111", "hola");
    expect(bumpUsage).not.toHaveBeenCalled();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ messages: [{ id: "m1" }] }) }));
    await sendTextForTenant(A, "whatsapp", "549111", "hola");
    expect(bumpUsage).toHaveBeenCalledTimes(1);
    expect(bumpUsage).toHaveBeenCalledWith(A, "messages_out");
  });

  it("si falla la medición posterior, el envío igual es ok", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ messages: [{ id: "m1" }] }) }));
    bumpUsage.mockRejectedValue(new Error("x"));
    expect(await sendTextForTenant(A, "whatsapp", "549111", "hola")).toEqual({ ok: true, messageId: "m1" });
  });

  it("envío ok marca ok", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ messages: [{ id: "m1" }] }) }));
    const r = await sendTextForTenant(A, "whatsapp", "549111", "hola");
    expect(r).toEqual({ ok: true, messageId: "m1" });
    expect(markOk).toHaveBeenCalledWith(A, "meta");
    expect(markErr).not.toHaveBeenCalled();
  });

  it("envío fallido por credencial marca error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ error: { message: "bad", code: 190 } }) }));
    const r = await sendTextForTenant(A, "whatsapp", "549111", "hola");
    expect(r.ok).toBe(false);
    expect(markErr).toHaveBeenCalledWith(A, "meta");
    expect(markOk).not.toHaveBeenCalled();
  });

  it("solo llama markIntegrationError ante falla de credencial", async () => {
    const fail = (status: number, code?: number) =>
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status, json: async () => ({ error: { message: "x", code } }) }));
    for (const [status, code] of [[400, 131047], [400, 131026], [500, undefined]] as const) {
      fail(status, code);
      await sendTextForTenant(A, "whatsapp", "549111", "hola");
    }
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("red")));
    await sendTextForTenant(A, "whatsapp", "549111", "hola");
    expect(markErr).not.toHaveBeenCalled();
    fail(401);
    await sendTextForTenant(A, "whatsapp", "549111", "hola");
    fail(400, 190);
    await sendTextForTenant(A, "whatsapp", "549111", "hola");
    expect(markErr).toHaveBeenCalledTimes(2);
  });

  it("dos ONG usan cada una su token", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ messages: [{ id: "m" }] }) });
    vi.stubGlobal("fetch", f);
    await sendTextForTenant(A, "whatsapp", "549111", "hola");
    await sendMessageForTenant(B, "whatsapp", "549111", { body: "hola" });
    expect(f.mock.calls[0][1].headers.Authorization).toBe("Bearer tok-A");
    expect(f.mock.calls[1][1].headers.Authorization).toBe("Bearer tok-B");
    expect(String(f.mock.calls[0][0])).toContain("/pn-A/");
    expect(String(f.mock.calls[1][0])).toContain("/pn-B/");
  });
});
