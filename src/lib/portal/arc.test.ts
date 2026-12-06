import { describe, expect, it } from "vitest";
import { orbArc } from "./arc";

describe("orbArc", () => {
  it("devuelve count puntos", () => {
    expect(orbArc(30, 5, 140)).toHaveLength(30);
  });
  it("es simétrico respecto de x=0", () => {
    const a = orbArc(30, 5, 140);
    a.forEach((p, i) => {
      const q = a[a.length - 1 - i];
      expect(p.x).toBeCloseTo(-q.x, 6);
      expect(p.y).toBeCloseTo(q.y, 6);
    });
  });
  it("ordena de izquierda a derecha", () => {
    const a = orbArc(30, 5, 140);
    for (let i = 1; i < a.length; i++) expect(a[i].x).toBeGreaterThan(a[i - 1].x);
  });
  it("nunca y negativa", () => {
    orbArc(30, 5, 180).forEach((p) => expect(p.y).toBeGreaterThanOrEqual(0));
  });
});
