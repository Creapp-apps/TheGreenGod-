import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./config", async (orig) => ({
  ...(await orig<typeof import("./config")>()),
  META_GRAPH_TOKEN: "tok",
  WHATSAPP_PHONE_NUMBER_ID: "pn1",
}));
import { sendMessage } from "./send";

describe("sendMessage", () => {
  beforeEach(() => vi.restoreAllMocks());
  it("reintenta como texto si Graph rechaza el interactivo", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: { message: "(#100) Invalid parameter" } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ messages: [{ id: "m1" }] }) });
    vi.stubGlobal("fetch", f);
    const r = await sendMessage("whatsapp", "5491122334455", {
      body: "Hola",
      buttons: [{ id: "a", title: "Uno" }],
    });
    expect(r).toEqual({ ok: true, messageId: "m1" });
    expect(f).toHaveBeenCalledTimes(2);
    const first = JSON.parse(f.mock.calls[0][1].body);
    const second = JSON.parse(f.mock.calls[1][1].body);
    expect(first.to).toBe("541122334455");
    expect(first.type).toBe("interactive");
    expect(second.type).toBe("text");
    expect(second.text.body).toBe("Hola\n\n1. Uno");
  });

  it("título inválido: manda texto plano sin lanzar", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ messages: [{ id: "m2" }] }) });
    vi.stubGlobal("fetch", f);
    const r = await sendMessage("whatsapp", "5491122334455", {
      body: "Hola",
      buttons: [{ id: "a", title: "a".repeat(21) }],
    });
    expect(r.ok).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.parse(f.mock.calls[0][1].body).type).toBe("text");
  });

  it("ambos intentos fallan: ok false", async () => {
    const f = vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: { message: "bad" } }) });
    vi.stubGlobal("fetch", f);
    const r = await sendMessage("whatsapp", "5491122334455", { body: "Hola", buttons: [{ id: "a", title: "Uno" }] });
    expect(r.ok).toBe(false);
  });
});
