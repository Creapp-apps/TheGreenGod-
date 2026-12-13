import { describe, expect, test } from "vitest";
import { idleState, shouldSendHeartbeat } from "./idle-timer";

const MIN = 60_000;
describe("idleState", () => {
  test("activo mientras falte más que el aviso", () => {
    expect(idleState({ lastActivityMs: 0, nowMs: 10 * MIN, limitMin: 30, warnSec: 60 })).toEqual({ phase: "active", remainingSec: 1200 });
  });
  test("aviso en los últimos 60 s, con cuenta regresiva", () => {
    expect(idleState({ lastActivityMs: 0, nowMs: 29 * MIN + 10_000, limitMin: 30, warnSec: 60 })).toEqual({ phase: "warning", remainingSec: 50 });
    expect(idleState({ lastActivityMs: 0, nowMs: 29 * MIN, limitMin: 30, warnSec: 60 }).phase).toBe("warning");
  });
  test("vencido al llegar al límite", () => {
    expect(idleState({ lastActivityMs: 0, nowMs: 30 * MIN, limitMin: 30, warnSec: 60 })).toEqual({ phase: "expired", remainingSec: 0 });
    expect(idleState({ lastActivityMs: 0, nowMs: 45 * MIN, limitMin: 30, warnSec: 60 }).phase).toBe("expired");
  });
});
describe("shouldSendHeartbeat", () => {
  test("como máximo uno cada 30 s", () => {
    expect(shouldSendHeartbeat(0, 29_000)).toBe(false);
    expect(shouldSendHeartbeat(0, 30_000)).toBe(true);
  });
});
