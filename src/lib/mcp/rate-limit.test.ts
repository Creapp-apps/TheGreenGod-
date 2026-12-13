import { describe, expect, test } from "vitest";
import { createLimiter } from "./rate-limit";

describe("createLimiter", () => {
  test("permite hasta el límite por ventana y luego bloquea; la ventana se renueva", () => {
    const l = createLimiter(3, 60_000);
    expect([l.allow("c1", 0), l.allow("c1", 1), l.allow("c1", 2), l.allow("c1", 3)]).toEqual([true, true, true, false]);
    expect(l.allow("c2", 3)).toBe(true);
    expect(l.allow("c1", 60_001)).toBe(true);
  });
});
