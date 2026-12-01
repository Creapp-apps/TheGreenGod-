import { describe, it, expect, vi, beforeEach } from "vitest";

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  convs: [] as Row[],
  msgs: [] as Row[],
  failUpdate: false,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "conversations") {
        return {
          upsert: (row: Row) => {
            let c = db.convs.find(
              (x) => x.channel === row.channel && x.external_id === row.external_id,
            );
            if (c) Object.assign(c, row);
            else {
              c = {
                id: `c${db.convs.length + 1}`,
                unread: 0,
                last_message_at: null,
                last_message_preview: null,
                last_inbound_at: null,
                ...row,
              };
              db.convs.push(c);
            }
            const snap = { ...c };
            return {
              select: () => ({ single: async () => ({ data: snap, error: null }) }),
            };
          },
          update: (patch: Row) => ({
            eq: async (_k: string, id: string) => {
              if (db.failUpdate) return { error: { message: "boom" } };
              Object.assign(db.convs.find((x) => x.id === id)!, patch);
              return { error: null };
            },
          }),
        };
      }
      return {
        upsert: (row: Row) => ({
          select: async () => {
            const dup =
              row.external_id != null &&
              db.msgs.some((m) => m.external_id === row.external_id);
            if (dup) return { data: [], error: null };
            db.msgs.push(row);
            return { data: [{ id: `m${db.msgs.length}` }], error: null };
          },
        }),
      };
    },
  }),
}));

import { recordInbound } from "./inbox";

const base = { channel: "whatsapp" as const, externalId: "549111" };
const t1 = new Date("2026-01-01T10:00:00Z");
const t2 = new Date("2026-01-01T11:00:00Z");

describe("recordInbound", () => {
  beforeEach(() => {
    db.convs = [];
    db.msgs = [];
    db.failUpdate = false;
  });

  it("mensaje nuevo: actualiza vista previa, last_message_at, last_inbound_at y unread", async () => {
    expect(await recordInbound({ ...base, messageExternalId: "w1", text: "hola", at: t1 })).toBe(true);
    expect(db.convs[0]).toMatchObject({
      last_message_preview: "hola",
      last_message_at: t1.toISOString(),
      last_inbound_at: t1.toISOString(),
      unread: 1,
    });
  });

  it("conversación nueva termina con vista previa y marcas tras el primer mensaje", async () => {
    await recordInbound({ ...base, text: "x".repeat(300), at: t1 });
    expect(db.convs).toHaveLength(1);
    expect((db.convs[0].last_message_preview as string).length).toBe(200);
    expect(db.convs[0].last_inbound_at).toBe(t1.toISOString());
  });

  it("reentrega: devuelve false y no toca vista previa, last_inbound_at ni unread", async () => {
    const m = { ...base, messageExternalId: "w1", text: "tengo diabetes", at: t1 };
    await recordInbound(m);
    db.convs[0].last_message_preview = "[dato de salud omitido]";
    expect(await recordInbound({ ...m, at: t2 })).toBe(false);
    expect(db.convs[0]).toMatchObject({
      last_message_preview: "[dato de salud omitido]",
      last_message_at: t1.toISOString(),
      last_inbound_at: t1.toISOString(),
      unread: 1,
    });
  });

  it("sin messageExternalId: cada entrega es nueva", async () => {
    expect(await recordInbound({ ...base, text: "a", at: t1 })).toBe(true);
    expect(await recordInbound({ ...base, text: "b", at: t2 })).toBe(true);
    expect(db.convs[0]).toMatchObject({ last_message_preview: "b", unread: 2 });
  });

  it("falla del update posterior lanza", async () => {
    db.failUpdate = true;
    await expect(recordInbound({ ...base, text: "a" })).rejects.toThrow(/conversations update/);
  });
});
