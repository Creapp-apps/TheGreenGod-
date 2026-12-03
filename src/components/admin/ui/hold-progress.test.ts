import { describe, expect, test } from "vitest";
import { holdProgress } from "./hold-progress";

describe("holdProgress", () => {
  test("proporcional al tiempo apretado", () => {
    expect(holdProgress(0, 3000)).toBe(0);
    expect(holdProgress(1500, 3000)).toBe(0.5);
  });
  test("se acota entre 0 y 1", () => {
    expect(holdProgress(-10, 3000)).toBe(0);
    expect(holdProgress(9000, 3000)).toBe(1);
  });
  test("duración inválida no divide por cero", () => {
    expect(holdProgress(100, 0)).toBe(1);
  });
});
