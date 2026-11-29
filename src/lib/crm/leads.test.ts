import { describe, expect, test } from "vitest";
import { nextLeadStatus } from "./types";

describe("nextLeadStatus", () => {
  test("pipeline: nuevo→calificando→calificado", () => {
    const s1 = nextLeadStatus("nuevo", "calificar");
    expect(s1).toBe("calificando");
    expect(nextLeadStatus(s1, "calificado")).toBe("calificado");
  });

  test("transición inválida tira", () => {
    expect(() => nextLeadStatus("fuera", "calificar")).toThrow();
  });
});
