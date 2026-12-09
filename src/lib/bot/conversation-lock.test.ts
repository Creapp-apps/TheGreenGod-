import { describe, expect, test } from "vitest";
import type { TenantDb } from "@/lib/tenant/db";
import { withConversationLock } from "./conversation-lock";

// Fila única en memoria con la semántica del CAS: toma solo si está libre o vencida.
function fakeDb() {
  const row = { lock: null as string | null };
  const db = {
    from: () => ({
      update(patch: { bot_lock_until: string | null }) {
        let expected: string | undefined;
        let cas = false;
        const b = {
          eq(c: string, v: string) {
            if (c === "bot_lock_until") expected = v;
            return b;
          },
          or() {
            cas = true;
            return b;
          },
          select() {
            const free = row.lock === null || Date.parse(row.lock) < Date.now();
            if (cas && !free) return Promise.resolve({ data: [], error: null });
            row.lock = patch.bot_lock_until;
            return Promise.resolve({ data: [{ id: "c" }], error: null });
          },
          then(res: (v: unknown) => unknown) {
            if (expected === undefined || row.lock === expected) row.lock = patch.bot_lock_until;
            return Promise.resolve({ error: null }).then(res);
          },
        };
        return b;
      },
    }),
  } as unknown as TenantDb;
  return { db, row };
}

describe("withConversationLock", () => {
  test("serializa ejecuciones concurrentes y suelta el lock", async () => {
    const { db, row } = fakeDb();
    const log: string[] = [];
    const job = (n: string) => async () => {
      log.push(`in ${n}`);
      await new Promise((r) => setTimeout(r, 50));
      log.push(`out ${n}`);
    };
    await Promise.all([withConversationLock(db, "c", job("a")), withConversationLock(db, "c", job("b")), withConversationLock(db, "c", job("c"))]);
    expect(log.filter((_, i) => i % 2 === 0).every((l) => l.startsWith("in"))).toBe(true);
    expect(log.map((l) => l[0] + l.at(-1)).join(" ")).toMatch(/^ia oa i\w o\w i\w o\w$/);
    expect(row.lock).toBeNull();
  });

  test("suelta el lock aunque la función falle", async () => {
    const { db, row } = fakeDb();
    await expect(withConversationLock(db, "c", async () => { throw new Error("x"); })).rejects.toThrow("x");
    expect(row.lock).toBeNull();
  });
});
