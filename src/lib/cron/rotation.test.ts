import { describe, expect, test } from "vitest";
import { ROTATION_STEP, rotateForDay } from "./rotation";

const DAY = 86_400_000;
const ids = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);

describe("rotateForDay", () => {
  test("es una rotación de la lista ordenada (sin perder ni repetir ONG)", () => {
    const r = rotateForDay([...ids(7)].reverse(), 5 * DAY);
    expect([...r].sort()).toEqual(ids(7));
  });
  test("con 60 ONG y lugar para 30, dos días seguidos cubren las 60", () => {
    const seen = new Set<string>();
    for (const day of [100, 101]) for (const id of rotateForDay(ids(60), day * DAY).slice(0, ROTATION_STEP)) seen.add(id);
    expect(seen.size).toBe(60);
  });
  test("con N que no es múltiplo del paso también cubre todas en dos días", () => {
    for (const n of [31, 45, 59, 75]) {
      const seen = new Set<string>();
      for (const day of [200, 201]) for (const id of rotateForDay(ids(n), day * DAY).slice(0, ROTATION_STEP)) seen.add(id);
      expect(seen.size, `n=${n}`).toBe(Math.min(n, 2 * ROTATION_STEP));
    }
  });
  test("listas vacías o de una ONG no fallan", () => {
    expect(rotateForDay([])).toEqual([]);
    expect(rotateForDay(["a"], 9 * DAY)).toEqual(["a"]);
  });
});
