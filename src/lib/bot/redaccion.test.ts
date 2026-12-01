import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { redactInboundText } from "./redaccion";

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let failOn: string | undefined;
let failUpdates = 0; // cantidad de updates que fallan antes de andar

// Cliente en memoria mínimo: select().eq()...maybeSingle() y update().eq().
function fakeDb() {
  return {
    from: (name: string) => ({
      select() {
        const filters: ((r: Row) => boolean)[] = [];
        const b = {
          eq(c: string, v: unknown) {
            filters.push((r) => r[c] === v);
            return b;
          },
          maybeSingle: async () => {
            if (failOn === name) return { data: null, error: { message: "boom con texto secreto" } };
            return { data: (tables[name] ?? []).find((r) => filters.every((f) => f(r))) ?? null, error: null };
          },
        };
        return b;
      },
      update(patch: Row) {
        return {
          eq: async (c: string, v: unknown) => {
            if (failOn === name || failUpdates > 0) {
              failUpdates = Math.max(0, failUpdates - 1);
              return { error: { message: "boom" } };
            }
            (tables[name] ?? []).filter((r) => r[c] === v).forEach((r) => Object.assign(r, patch));
            return { error: null };
          },
        };
      },
    }),
  } as never;
}

const REDACTED = "[dato de salud omitido]";
const DIAG = "Fibromialgia con dolor crónico";

beforeEach(() => {
  failOn = undefined;
  failUpdates = 0;
  tables = {
    messages: [
      { id: "m1", conversation_id: "c1", external_id: "w1", text: "hola" },
      { id: "m2", conversation_id: "c1", external_id: "w2", text: DIAG },
      { id: "m3", conversation_id: "c2", external_id: "w2", text: "otra conversación" },
    ],
    conversations: [
      { id: "c1", last_message_preview: DIAG },
      { id: "c2", last_message_preview: "otra conversación" },
    ],
  };
});
afterEach(() => vi.restoreAllMocks());

describe("redactInboundText", () => {
  test("reemplaza el texto del entrante y el preview, sin tocar lo demás", async () => {
    await redactInboundText(fakeDb(), "c1", "w2");
    expect(tables.messages.map((m) => m.text)).toEqual(["hola", REDACTED, "otra conversación"]);
    expect(tables.conversations.map((c) => c.last_message_preview)).toEqual([REDACTED, "otra conversación"]);
  });

  test("id nulo o mensaje inexistente: true, sin lanzar ni cambiar nada", async () => {
    await expect(redactInboundText(fakeDb(), "c1", null)).resolves.toBe(true);
    await expect(redactInboundText(fakeDb(), "c1", "nope")).resolves.toBe(true);
    expect(tables.messages[1].text).toBe(DIAG);
    expect(tables.conversations[0].last_message_preview).toBe(DIAG);
  });

  test("un update falla y el reintento anda: true", async () => {
    failUpdates = 1;
    await expect(redactInboundText(fakeDb(), "c1", "w2")).resolves.toBe(true);
    expect(tables.messages[1].text).toBe(REDACTED);
    expect(tables.conversations[0].last_message_preview).toBe(REDACTED);
  });

  test("fallan ambos intentos: false, sin lanzar ni loguear texto", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    failOn = "messages";
    await expect(redactInboundText(fakeDb(), "c1", "w2")).resolves.toBe(false);
    failOn = undefined;
    failUpdates = 2;
    await expect(redactInboundText(fakeDb(), "c1", "w2")).resolves.toBe(false);
    expect(JSON.stringify(err.mock.calls)).not.toContain(DIAG);
  });
});
