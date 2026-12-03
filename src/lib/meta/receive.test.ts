import { beforeEach, describe, expect, test, vi } from "vitest";

const recordInbound = vi.hoisted(() => vi.fn());
vi.mock("./inbox", () => ({ recordInbound }));
vi.mock("@/lib/bot/runner", () => ({ maybeRunBot: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("./ig-profile", () => ({ fetchIgProfile: vi.fn(async () => null) }));

import { handleEvent } from "./receive";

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
    await handleEvent(waPayload("wamid.1"));
    expect(recordInbound).toHaveBeenCalledTimes(1);
    expect(recordInbound).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "whatsapp",
        externalId: "5491155550000",
        messageExternalId: "wamid.1",
        text: "hola",
      }),
    );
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
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => admin }));
    vi.doUnmock("./inbox");
    const real = await vi.importActual<typeof import("./inbox")>("./inbox");

    const msg = {
      channel: "whatsapp" as const,
      externalId: "5491155550000",
      messageExternalId: "wamid.dup",
      text: "hola",
    };
    await real.recordInbound(msg);
    await real.recordInbound(msg);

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
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => admin }));
    vi.doUnmock("./inbox");
    const real = await vi.importActual<typeof import("./inbox")>("./inbox");
    const res = await real.recordInbound({ channel: "whatsapp", externalId: "1", messageExternalId: "m", text: "hola" });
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
