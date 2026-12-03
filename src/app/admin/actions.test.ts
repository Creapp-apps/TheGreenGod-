import { beforeEach, describe, expect, test, vi } from "vitest";

const sendText = vi.hoisted(() => vi.fn());
const recordOutbound = vi.hoisted(() => vi.fn());
const updates = vi.hoisted(() => [] as Record<string, unknown>[]);
const state = vi.hoisted(() => ({
  conv: null as Record<string, unknown> | null,
  updateError: null as { message: string } | null,
}));

const requirePermission = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("@/lib/auth/roles", () => ({ requirePermission }));
vi.mock("@/lib/meta/send", () => ({ sendText }));
vi.mock("@/lib/meta/inbox", () => ({ recordOutbound }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ single: async () => ({ data: state.conv }) }),
      }),
      update: (patch: Record<string, unknown>) => {
        updates.push(patch);
        return { eq: async () => ({ error: state.updateError }) };
      },
    }),
  }),
}));

import { sendReply, getConversationMessages, markConversationRead } from "./actions";

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

describe("sendReply", () => {
  beforeEach(() => {
    sendText.mockReset().mockResolvedValue({ ok: true, messageId: "wamid.x" });
    recordOutbound.mockReset().mockResolvedValue(undefined);
    updates.length = 0;
    state.updateError = null;
  });

  test("sendReply bloquea WhatsApp fuera de 24h", async () => {
    state.conv = {
      id: "c1",
      channel: "whatsapp",
      external_id: "549115",
      last_inbound_at: hoursAgo(25),
    };
    const res = await sendReply("c1", "hola");
    expect(res).toEqual({ ok: false, error: "ventana_24h" });
    expect(sendText).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });

  test("respuesta humana desactiva el bot", async () => {
    state.conv = {
      id: "c1",
      channel: "whatsapp",
      external_id: "549115",
      last_inbound_at: hoursAgo(1),
    };
    const res = await sendReply("c1", "hola");
    expect(res.ok).toBe(true);
    expect(sendText).toHaveBeenCalledWith("whatsapp", "549115", "hola");
    expect(recordOutbound).toHaveBeenCalledTimes(1);
    expect(updates).toContainEqual({ handled_by: "human", bot_active: false });
  });

  test("canales no-WhatsApp no tienen ventana de 24h", async () => {
    state.conv = {
      id: "c2",
      channel: "instagram",
      external_id: "igsid",
      last_inbound_at: hoursAgo(100),
    };
    const res = await sendReply("c2", "hola");
    expect(res.ok).toBe(true);
    expect(sendText).toHaveBeenCalledTimes(1);
  });

  test("si falla el update de standdown no envía", async () => {
    state.updateError = { message: "db" };
    state.conv = {
      id: "c3",
      channel: "instagram",
      external_id: "igsid",
      last_inbound_at: hoursAgo(1),
    };
    const res = await sendReply("c3", "hola");
    expect(res).toEqual({ ok: false, error: "No se pudo tomar la conversación." });
    expect(sendText).not.toHaveBeenCalled();
  });

  test("WhatsApp con last_inbound_at null o inválido se bloquea", async () => {
    for (const v of [null, "no-es-fecha"]) {
      state.conv = { id: "c4", channel: "whatsapp", external_id: "549", last_inbound_at: v };
      expect(await sendReply("c4", "hola")).toEqual({ ok: false, error: "ventana_24h" });
    }
    expect(sendText).not.toHaveBeenCalled();
  });

  test("si recordOutbound tira, igual devuelve ok", async () => {
    recordOutbound.mockRejectedValue(new Error("x"));
    state.conv = { id: "c5", channel: "instagram", external_id: "ig", last_inbound_at: hoursAgo(1) };
    expect((await sendReply("c5", "hola")).ok).toBe(true);
  });

  test("si sendText falla el bot queda apagado (ya tomó el humano)", async () => {
    sendText.mockResolvedValue({ ok: false, error: "boom" });
    state.conv = {
      id: "c2",
      channel: "messenger",
      external_id: "psid",
      last_inbound_at: hoursAgo(1),
    };
    const res = await sendReply("c2", "hola");
    expect(res).toEqual({ ok: false, error: "boom" });
    expect(updates).toContainEqual({ handled_by: "human", bot_active: false });
  });
});

describe("permiso de bandeja", () => {
  test("sendReply, lectura y marcado exigen bandeja; sin permiso no envía ni consulta", async () => {
    requirePermission.mockRejectedValue(new Error("REDIRECT:/acceso-denegado"));
    sendText.mockClear();
    await expect(sendReply("c1", "hola")).rejects.toThrow("REDIRECT");
    await expect(getConversationMessages("c1")).rejects.toThrow("REDIRECT");
    await expect(markConversationRead("c1")).rejects.toThrow("REDIRECT");
    expect(requirePermission).toHaveBeenCalledWith("bandeja");
    expect(sendText).not.toHaveBeenCalled();
    requirePermission.mockResolvedValue({});
  });
});
