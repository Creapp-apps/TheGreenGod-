import { beforeEach, describe, expect, test, vi } from "vitest";

const sendText = vi.hoisted(() => vi.fn());
const recordOutbound = vi.hoisted(() => vi.fn());
const updates = vi.hoisted(() => [] as Record<string, unknown>[]);
const state = vi.hoisted(() => ({
  conv: null as Record<string, unknown> | null,
}));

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
        return { eq: async () => ({ error: null }) };
      },
    }),
  }),
}));

import { sendReply } from "./actions";

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

describe("sendReply", () => {
  beforeEach(() => {
    sendText.mockReset().mockResolvedValue({ ok: true, messageId: "wamid.x" });
    recordOutbound.mockReset();
    updates.length = 0;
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

  test("si sendText falla no apaga el bot", async () => {
    sendText.mockResolvedValue({ ok: false, error: "boom" });
    state.conv = {
      id: "c2",
      channel: "messenger",
      external_id: "psid",
      last_inbound_at: hoursAgo(1),
    };
    const res = await sendReply("c2", "hola");
    expect(res).toEqual({ ok: false, error: "boom" });
    expect(updates).toHaveLength(0);
  });
});
