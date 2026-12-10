import { describe, it, expect, vi, beforeEach } from "vitest";

import { sendMessage, sendReaction } from "./send";

const creds = { appSecret: "s", verifyToken: "v", graphToken: "tok", phoneNumberId: "pn1" };

describe("sendMessage", () => {
  beforeEach(() => vi.restoreAllMocks());
  it("reintenta como texto si Graph rechaza el interactivo", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: { message: "(#100) Invalid parameter" } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ messages: [{ id: "m1" }] }) });
    vi.stubGlobal("fetch", f);
    const r = await sendMessage(creds, "whatsapp", "5491122334455", {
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
    const r = await sendMessage(creds, "whatsapp", "5491122334455", {
      body: "Hola",
      buttons: [{ id: "a", title: "a".repeat(21) }],
    });
    expect(r.ok).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.parse(f.mock.calls[0][1].body).type).toBe("text");
  });

  it("la URL usa creds.phoneNumberId y Authorization el graphToken", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ messages: [{ id: "m3" }] }) });
    vi.stubGlobal("fetch", f);
    await sendMessage({ ...creds, phoneNumberId: "pn-X", graphToken: "tok-X" }, "whatsapp", "5491122334455", { body: "Hola" });
    expect(String(f.mock.calls[0][0])).toContain("/pn-X/messages");
    expect(f.mock.calls[0][1].headers.Authorization).toBe("Bearer tok-X");
  });

  it("sin phoneNumberId no llama a Meta", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const r = await sendMessage({ ...creds, phoneNumberId: undefined }, "whatsapp", "5491122334455", { body: "Hola" });
    expect(r.ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it("ambos intentos fallan: ok false", async () => {
    const f = vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: { message: "bad" } }) });
    vi.stubGlobal("fetch", f);
    const r = await sendMessage(creds, "whatsapp", "5491122334455", { body: "Hola", buttons: [{ id: "a", title: "Uno" }] });
    expect(r.ok).toBe(false);
  });
});

describe("sendReaction", () => {
  const ok = () => vi.fn().mockResolvedValue({ ok: true, json: async () => ({ messages: [{ id: "r1" }] }) });
  beforeEach(() => vi.restoreAllMocks());

  it("WhatsApp: reaction con el ID del mensaje; emoji vacío quita la reacción", async () => {
    const f = ok();
    vi.stubGlobal("fetch", f);
    await sendReaction(creds, "whatsapp", "5491122334455", "wamid.X", "👍");
    await sendReaction(creds, "whatsapp", "5491122334455", "wamid.X", null);
    const a = JSON.parse(f.mock.calls[0][1].body);
    const b = JSON.parse(f.mock.calls[1][1].body);
    expect(a).toMatchObject({ messaging_product: "whatsapp", to: "541122334455", type: "reaction", reaction: { message_id: "wamid.X", emoji: "👍" } });
    expect(b.reaction).toEqual({ message_id: "wamid.X", emoji: "" });
  });

  it("Instagram: react (corazón = love, el resto emoji) y unreact", async () => {
    const f = ok();
    vi.stubGlobal("fetch", f);
    const ig = { ...creds, igUserId: "igu" };
    await sendReaction(ig, "instagram", "ig1", "mid.1", "❤️");
    await sendReaction(ig, "instagram", "ig1", "mid.1", "👍");
    await sendReaction(ig, "instagram", "ig1", "mid.1", null);
    expect(String(f.mock.calls[0][0])).toContain("/igu/messages");
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ recipient: { id: "ig1" }, sender_action: "react", payload: { message_id: "mid.1", reaction: "love" } });
    expect(JSON.parse(f.mock.calls[1][1].body).payload.reaction).toBe("👍");
    expect(JSON.parse(f.mock.calls[2][1].body)).toEqual({ recipient: { id: "ig1" }, sender_action: "unreact", payload: { message_id: "mid.1" } });
  });

  it("Messenger no está soportado", async () => {
    expect((await sendReaction(creds, "messenger", "x", "m", "👍")).ok).toBe(false);
  });
});
