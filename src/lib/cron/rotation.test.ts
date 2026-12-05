import { describe, expect, test } from "vitest";
import { ROTATION_STEP, rotateForDay } from "./rotation";

const DAY = 86_400_000;
const ids = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);

describe("rotateForDay", () => {
  test("es una rotación de la lista ordenada (sin perder ni repetir ONG)", () => {
    const r = rotateForDay([...ids(7)].reverse(), 5 * DAY);
    expect([...r].sort()).toEqual(ids(7));
  });
  test("con 60 ONG y lugar para 20 por corrida, todas se procesan dentro de ceil(60 / paso) días", () => {
    const days = Math.ceil(60 / ROTATION_STEP);
    const seen = new Set<string>();
    for (let d = 0; d < days; d++) for (const id of rotateForDay(ids(60), (300 + d) * DAY).slice(0, 20)) seen.add(id);
    expect(seen.size).toBe(60);
  });
  test("cualquier N cubre todas en ceil(N / paso) días si entran al menos `paso` por corrida", () => {
    for (const n of [11, 31, 45, 59, 60, 75, 120]) {
      for (const cap of [ROTATION_STEP, 20]) {
        const seen = new Set<string>();
        for (let d = 0; d < Math.ceil(n / ROTATION_STEP); d++) for (const id of rotateForDay(ids(n), (400 + d) * DAY).slice(0, cap)) seen.add(id);
        expect(seen.size, `n=${n} cap=${cap}`).toBe(n);
      }
    }
  });
  test("listas vacías o de una ONG no fallan", () => {
    expect(rotateForDay([])).toEqual([]);
    expect(rotateForDay(["a"], 9 * DAY)).toEqual(["a"]);
  });
});
