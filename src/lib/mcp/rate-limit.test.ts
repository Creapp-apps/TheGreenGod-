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

describe("createLimiter: costo y over", () => {
  test("un lote cuenta por cada llamada y no entra si excede el límite", () => {
    const l = createLimiter(5, 60_000);
    expect(l.allow("c", 0, 4)).toBe(true);
    expect(l.allow("c", 1, 2)).toBe(false);
    expect(l.allow("c", 2, 1)).toBe(true);
    expect(l.allow("x", 0, 6)).toBe(false);
  });
  test("over avisa sin sumar", () => {
    const l = createLimiter(2, 60_000);
    expect(l.over("k", 0)).toBe(false);
    l.allow("k", 0);
    l.allow("k", 1);
    expect(l.over("k", 2)).toBe(true);
    expect(l.over("k", 60_001)).toBe(false);
  });
});
