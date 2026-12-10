import { beforeEach, describe, expect, test, vi } from "vitest";

const recordInbound = vi.hoisted(() => vi.fn());
const recordReaction = vi.hoisted(() => vi.fn());
vi.mock("./inbox", () => ({ recordInbound, recordReaction }));
vi.mock("@/lib/bot/runner", () => ({ maybeRunBot: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: vi.fn() }));
vi.mock("./ig-profile", () => ({ fetchIgProfile: vi.fn(async () => null) }));
const bumpUsage = vi.hoisted(() => vi.fn(async () => ({ level: "ok", monthTotal: 1, limit: null })));
vi.mock("@/lib/usage/usage", () => ({ bumpUsage }));

import { handleEvent } from "./receive";
import { maybeRunBot } from "@/lib/bot/runner";

const CREDS = { appSecret: "s", verifyToken: "v", graphToken: "g" };
const TA = "11111111-1111-4111-8111-111111111111";

const waPayload = (id: string) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      changes: [
        {
          field: "messages",
          value: {
            contacts: [{ wa_id: "5491155550000", profile: { name: "Ana" } }],
            messages: [
              {
                from: "5491155550000",
                id,
                timestamp: "1700000000",
                type: "text",
                text: { body: "hola" },
              },
            ],
          },
        },
      ],
    },
  ],
});

describe("handleEvent", () => {
  beforeEach(() => recordInbound.mockReset());

  test("WhatsApp text entrante llama recordInbound una vez", async () => {
    await handleEvent(TA, CREDS, waPayload("wamid.1"));
    expect(recordInbound).toHaveBeenCalledTimes(1);
    expect(recordInbound).toHaveBeenCalledWith(
      TA,
      expect.objectContaining({
        channel: "whatsapp",
        externalId: "5491155550000",
        messageExternalId: "wamid.1",
        text: "hola",
      }),
    );
  });
});

describe("handleEvent: la ONG llega por parámetro y se usa en todo", () => {
  beforeEach(() => {
    recordInbound.mockReset().mockResolvedValue(true);
    vi.mocked(maybeRunBot).mockReset();
  });

  test("el bot corre con la misma ONG que guardó el mensaje; ids de ONG del payload se ignoran", async () => {
    const OTRA = "22222222-2222-4222-8222-222222222222";
    const payload = { ...waPayload("wamid.7"), tenant_id: OTRA, entry: [{ ...waPayload("wamid.7").entry[0], tenant_id: OTRA }] };
    await handleEvent(TA, CREDS, payload);
    expect(recordInbound.mock.calls[0][0]).toBe(TA);
    expect(vi.mocked(maybeRunBot).mock.calls[0][0]).toBe(TA);
    expect(JSON.stringify([...recordInbound.mock.calls, ...vi.mocked(maybeRunBot).mock.calls])).not.toContain(OTRA);
  });

  test("mensaje nuevo suma messages_in de la ONG; duplicado no", async () => {
    bumpUsage.mockClear();
    await handleEvent(TA, CREDS, waPayload("wamid.8"));
    expect(bumpUsage).toHaveBeenCalledWith(TA, "messages_in");
    bumpUsage.mockClear();
    recordInbound.mockResolvedValue(false);
    await handleEvent(TA, CREDS, waPayload("wamid.8"));
    expect(bumpUsage).not.toHaveBeenCalled();
  });

  test("objetos que no son mensajería (page, otros) se ignoran sin escribir", async () => {
    await handleEvent(TA, CREDS, { object: "page", entry: [{ messaging: [{ sender: { id: "1" }, message: { mid: "m", text: "x" } }] }] });
    expect(recordInbound).not.toHaveBeenCalled();
  });
});

describe("recordInbound idempotencia (admin mockeado)", () => {
  test("webhook duplicado: upsert de messages con ignoreDuplicates sobre external_id", async () => {
    vi.resetModules();
    const messagesUpsert = vi
      .fn()
      .mockReturnValue({ select: async () => ({ data: [{ id: "m1" }], error: null }) });
    const update = vi.fn(() => ({ eq: vi.fn().mockResolvedValue({}) }));
    const admin = {
      from: vi.fn((table: string) => {
        if (table === "conversations") {
          return {
            upsert: () => ({
              select: () => ({
                single: async () => ({
                  data: { id: "c1", unread: 0, last_inbound_at: "2026-01-01T00:00:00Z" },
                  error: null,
                }),
              }),
            }),
            update,
          };
        }
        return { upsert: messagesUpsert };
      }),
    };
    vi.doMock("@/lib/tenant/db", () => ({ getTenantDb: () => admin }));
    vi.doUnmock("./inbox");
    const real = await vi.importActual<typeof import("./inbox")>("./inbox");

    const msg = {
      channel: "whatsapp" as const,
      externalId: "5491155550000",
      messageExternalId: "wamid.dup",
      text: "hola",
    };
    await real.recordInbound(TA, msg);
    await real.recordInbound(TA, msg);

    expect(messagesUpsert).toHaveBeenCalledTimes(2);
    for (const call of messagesUpsert.mock.calls) {
      expect(call[0]).toMatchObject({ external_id: "wamid.dup", direction: "in" });
      expect(call[1]).toEqual({
        onConflict: "tenant_id,external_id",
        ignoreDuplicates: true,
      });
    }
  });
});

describe("recordInbound detección NEW", () => {
  async function run(selectData: unknown[]) {
    vi.resetModules();
    const update = vi.fn(() => ({ eq: vi.fn().mockResolvedValue({}) }));
    const admin = {
      from: vi.fn((table: string) =>
        table === "conversations"
          ? {
              upsert: () => ({
                select: () => ({ single: async () => ({ data: { id: "c1", unread: 0, last_inbound_at: "2026-01-01T00:00:00Z" }, error: null }) }),
              }),
              update,
            }
          : { upsert: () => ({ select: async () => ({ data: selectData, error: null }) }) },
      ),
    };
    vi.doMock("@/lib/tenant/db", () => ({ getTenantDb: () => admin }));
    vi.doUnmock("./inbox");
    const real = await vi.importActual<typeof import("./inbox")>("./inbox");
    const res = await real.recordInbound(TA, { channel: "whatsapp", externalId: "1", messageExternalId: "m", text: "hola" });
    return { res, update };
  }

  test("duplicado (select vacío) => false y sin update de unread", async () => {
    const { res, update } = await run([]);
    expect(res).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  test("nuevo => true y update de unread", async () => {
    const { res, update } = await run([{ id: "m1" }]);
    expect(res).toBe(true);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ unread: 1, last_message_preview: "hola" }),
    );
  });
});

describe("handleEvent: deferBot", () => {
  beforeEach(() => {
    recordInbound.mockReset();
    bumpUsage.mockClear();
    vi.mocked(maybeRunBot).mockReset();
  });

  test("con deferBot registra y devuelve el descriptor sin correr el bot", async () => {
    recordInbound.mockResolvedValue(true);
    const out = await handleEvent(TA, CREDS, waPayload("wamid.d1"), { deferBot: true });
    expect(recordInbound).toHaveBeenCalledTimes(1);
    expect(bumpUsage).toHaveBeenCalled();
    expect(maybeRunBot).not.toHaveBeenCalled();
    expect(out).toEqual([
      { channel: "whatsapp", externalId: "5491155550000", text: "hola", interactiveId: null, messageExternalId: "wamid.d1" },
    ]);
  });

  test("con deferBot un duplicado no devuelve nada", async () => {
    recordInbound.mockResolvedValue(false);
    expect(await handleEvent(TA, CREDS, waPayload("wamid.d2"), { deferBot: true })).toEqual([]);
  });

  test("sin deferBot corre el bot como siempre y devuelve []", async () => {
    recordInbound.mockResolvedValue(true);
    expect(await handleEvent(TA, CREDS, waPayload("wamid.d3"))).toEqual([]);
    expect(maybeRunBot).toHaveBeenCalledTimes(1);
  });
});

describe("handleEvent: reacciones de la persona", () => {
  beforeEach(() => {
    recordInbound.mockReset().mockResolvedValue(true);
    recordReaction.mockReset();
    vi.mocked(maybeRunBot).mockReset();
  });

  const waReaction = (reaction: Record<string, unknown>) => ({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: { messages: [{ from: "5491155550000", id: "wamid.R", timestamp: "1700000000", type: "reaction", reaction }] } }] }],
  });

  test("WhatsApp: se anota en el mensaje reaccionado; no es un mensaje nuevo ni lo ve el bot", async () => {
    await handleEvent(TA, CREDS, waReaction({ message_id: "wamid.OUT", emoji: "👍" }));
    expect(recordReaction).toHaveBeenCalledWith(TA, "wamid.OUT", "👍");
    expect(recordInbound).not.toHaveBeenCalled();
    expect(maybeRunBot).not.toHaveBeenCalled();
  });

  test("WhatsApp: sin emoji es que la quitó", async () => {
    await handleEvent(TA, CREDS, waReaction({ message_id: "wamid.OUT" }));
    expect(recordReaction).toHaveBeenCalledWith(TA, "wamid.OUT", null);
  });

  test("Instagram: react con emoji, react solo con nombre y unreact", async () => {
    const ev = (reaction: Record<string, unknown>) => ({ object: "instagram", entry: [{ messaging: [{ sender: { id: "ig1" }, reaction }] }] });
    await handleEvent(TA, CREDS, ev({ mid: "m1", action: "react", reaction: "love", emoji: "❤️" }));
    await handleEvent(TA, CREDS, ev({ mid: "m2", action: "react", reaction: "like" }));
    await handleEvent(TA, CREDS, ev({ mid: "m3", action: "unreact" }));
    expect(recordReaction.mock.calls).toEqual([[TA, "m1", "❤️"], [TA, "m2", "👍"], [TA, "m3", null]]);
    expect(recordInbound).not.toHaveBeenCalled();
    expect(maybeRunBot).not.toHaveBeenCalled();
  });
});
