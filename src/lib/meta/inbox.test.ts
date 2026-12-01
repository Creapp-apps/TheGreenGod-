import { describe, it, expect, vi, beforeEach } from "vitest";

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  convs: [] as Row[],
  msgs: [] as Row[],
  failUpdates: 0,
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
            if (c) {
              for (const k of ["last_message_at", "last_message_preview", "last_inbound_at"])
                if (k in row) throw new Error(`upsert no debe enviar ${k}`);
              Object.assign(c, row);
            }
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
          update: (patch: Row) => {
            const apply = (id: string, orFilter?: string) => {
              if (db.failUpdates > 0) {
                db.failUpdates--;
                return { error: { message: "boom" } };
              }
              const row = db.convs.find((x) => x.id === id)!;
              if (orFilter) {
                const lt = orFilter.split("last_inbound_at.lt.")[1];
                const cur = row.last_inbound_at as string | null;
                if (!(cur == null || cur < lt)) return { error: null };
              }
              Object.assign(row, patch);
              return { error: null };
            };
            return {
              eq: (_k: string, id: string) => ({
                or: async (f: string) => apply(id, f),
                then: (res: (v: unknown) => unknown) => Promise.resolve(apply(id)).then(res),
              }),
            };
          },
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
    db.failUpdates = 0;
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

  it("update falla una vez: reintenta, marcas seteadas, true", async () => {
    db.failUpdates = 1;
    expect(await recordInbound({ ...base, messageExternalId: "w1", text: "a", at: t1 })).toBe(true);
    expect(db.convs[0]).toMatchObject({ last_inbound_at: t1.toISOString(), unread: 1 });
  });

  it("update completo falla dos veces: el update angosto deja last_inbound_at, true, sin log de texto", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    db.failUpdates = 2;
    expect(await recordInbound({ ...base, messageExternalId: "w1", text: "secreto", at: t1 })).toBe(true);
    expect(db.convs[0].last_inbound_at).toBe(t1.toISOString());
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain("secreto");
    expect(logged).not.toContain("w1");
    log.mockRestore();
  });

  it("update angosto monótono: null y más nuevo escriben, más viejo no retrocede", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    db.failUpdates = 2;
    await recordInbound({ ...base, text: "a", at: t2 }); // null -> t2
    expect(db.convs[0].last_inbound_at).toBe(t2.toISOString());
    db.failUpdates = 2;
    await recordInbound({ ...base, text: "b", at: t1 }); // más viejo: no retrocede
    expect(db.convs[0].last_inbound_at).toBe(t2.toISOString());
    const t3 = new Date("2026-01-01T12:00:00Z");
    db.failUpdates = 2;
    await recordInbound({ ...base, text: "c", at: t3 }); // más nuevo
    expect(db.convs[0].last_inbound_at).toBe(t3.toISOString());
    log.mockRestore();
  });

  it("todo falla: true, no lanza, log genérico sin texto ni ids", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    db.failUpdates = 4;
    expect(await recordInbound({ ...base, messageExternalId: "w1", text: "secreto", at: t1 })).toBe(true);
    expect(db.convs[0].last_inbound_at).toBeNull();
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("[inbox]");
    expect(logged).not.toContain("secreto");
    expect(logged).not.toContain("w1");
    expect(logged).not.toContain("549111");
    log.mockRestore();
  });

  it("duplicado con last_inbound_at null: repara marcas y vista previa, false", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const m = { ...base, messageExternalId: "w1", text: "hola", at: t1 };
    db.failUpdates = 4;
    await recordInbound(m);
    expect(db.convs[0].last_inbound_at).toBeNull();
    expect(await recordInbound(m)).toBe(false);
    expect(db.convs[0]).toMatchObject({
      last_message_preview: "hola",
      last_message_at: t1.toISOString(),
      last_inbound_at: t1.toISOString(),
    });
    log.mockRestore();
  });
});
