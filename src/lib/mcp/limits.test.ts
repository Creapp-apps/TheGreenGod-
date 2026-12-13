import { describe, expect, test } from "vitest";
import { DEFAULT_LIMITS, clampLimits } from "./limits";

describe("limits", () => {
  test("valores por defecto", () => {
    expect(DEFAULT_LIMITS).toEqual({ sessionIdleMin: 30, connectionIdleMin: 15, maxLifeMin: 480, pendingTtlMin: 10 });
  });
  test("clampLimits fuerza los rangos 10–60 y 5–30", () => {
    expect(clampLimits({ sessionIdleMin: 5 }).sessionIdleMin).toBe(10);
    expect(clampLimits({ sessionIdleMin: 90 }).sessionIdleMin).toBe(60);
    expect(clampLimits({ connectionIdleMin: 1 }).connectionIdleMin).toBe(5);
    expect(clampLimits({ connectionIdleMin: 99 }).connectionIdleMin).toBe(30);
  });
  test("sin valores usa los por defecto; redondea y descarta no numéricos", () => {
    expect(clampLimits({})).toEqual(DEFAULT_LIMITS);
    expect(clampLimits({ sessionIdleMin: 20.6 }).sessionIdleMin).toBe(21);
    expect(clampLimits({ sessionIdleMin: Number.NaN }).sessionIdleMin).toBe(30);
  });
});
