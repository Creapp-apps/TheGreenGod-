import { describe, expect, it } from "vitest";
import { claimNext, remaining, simulateOther, type SlotState } from "./slots";

const s = (capacity: number, taken: number[]): SlotState => ({ capacity, taken });

describe("slots", () => {
  it("claimNext asigna el menor cupo libre", () => {
    const r = claimNext(s(5, [1, 2, 4]));
    expect(r.seq).toBe(3);
    expect(r.state.taken).toContain(3);
  });
  it("claimNext en lleno devuelve seq null y no cambia el estado", () => {
    const full = s(3, [1, 2, 3]);
    const r = claimNext(full);
    expect(r.seq).toBeNull();
    expect(r.state).toEqual(full);
  });
  it("simulateOther nunca supera la capacidad", () => {
    let st = s(4, []);
    for (let i = 0; i < 20; i++) st = simulateOther(st, Math.random);
    expect(st.taken).toHaveLength(4);
    expect(new Set(st.taken).size).toBe(4);
  });
  it("simulateOther ocupa un cupo que estaba libre", () => {
    const before = s(5, [1, 2]);
    const after = simulateOther(before, () => 0);
    expect(after.taken).toHaveLength(3);
    expect(before.taken).not.toContain(after.taken[2]);
  });
  it("remaining = capacity - taken.length", () => {
    expect(remaining(s(30, [1, 2, 3]))).toBe(27);
  });
});
