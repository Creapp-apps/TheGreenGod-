import { describe, expect, it } from "vitest";
import { easeInOutCubic, GH, gardenPlants, grassClumps, lanternPositions, mulberry32 } from "./greenhouse-layout";

describe("mulberry32", () => {
  it("es determinista y queda en [0,1)", () => {
    const a = mulberry32(5);
    const b = mulberry32(5);
    for (let i = 0; i < 50; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("lanternPositions", () => {
  it("devuelve count posiciones", () => {
    expect(lanternPositions(30)).toHaveLength(30);
    expect(lanternPositions(0)).toEqual([]);
  });
  it("quedan dentro del invernadero y bajo el cumbrero", () => {
    for (const [x, y, z] of lanternPositions(30)) {
      expect(Math.abs(x)).toBeLessThan(GH.halfW);
      expect(y).toBeLessThan(GH.ridgeH);
      expect(y).toBeGreaterThan(GH.eaveH);
      expect(z).toBeLessThan(GH.frontZ);
      expect(z).toBeGreaterThan(GH.frontZ - GH.length);
    }
  });
  it("el cupo 1 es el más cercano a la puerta y la profundidad no retrocede", () => {
    const p = lanternPositions(30);
    for (let i = 1; i < p.length; i++) expect(p[i][2]).toBeLessThanOrEqual(p[i - 1][2]);
  });
  it("alterna hileras izquierda y derecha", () => {
    const p = lanternPositions(4);
    expect(Math.sign(p[0][0])).toBe(-Math.sign(p[1][0]));
  });
});

describe("gardenPlants", () => {
  it("devuelve count plantas, determinista por semilla", () => {
    expect(gardenPlants(3, 40)).toHaveLength(40);
    expect(gardenPlants(3, 40)).toEqual(gardenPlants(3, 40));
    expect(gardenPlants(3, 40)).not.toEqual(gardenPlants(4, 40));
  });
  it("deja libre el sendero y no invade el invernadero", () => {
    for (const p of gardenPlants(9, 200)) {
      expect(Math.abs(p.x)).toBeGreaterThanOrEqual(GH.pathHalfW);
      const insideGh = Math.abs(p.x) < GH.halfW + 0.5 && p.z < GH.frontZ + 0.5 && p.z > GH.frontZ - GH.length - 0.5;
      expect(insideGh).toBe(false);
    }
  });
});

describe("grassClumps", () => {
  it("devuelve count matas, determinista por semilla", () => {
    expect(grassClumps(5, 300)).toHaveLength(300);
    expect(grassClumps(5, 300)).toEqual(grassClumps(5, 300));
  });
  it("no pisa el sendero ni entra al invernadero", () => {
    for (const g of grassClumps(2, 600)) {
      expect(Math.abs(g.x)).toBeGreaterThanOrEqual(GH.pathHalfW);
      const insideGh = Math.abs(g.x) < GH.halfW + 0.3 && g.z < GH.frontZ + 0.3 && g.z > GH.frontZ - GH.length - 0.3;
      expect(insideGh).toBe(false);
    }
  });
  it("queda a más de 3 m de la cámara (z≈5.5)", () => {
    for (const g of grassClumps(2, 600)) expect(g.z).toBeLessThan(2.5);
  });
});

describe("easeInOutCubic", () => {
  it("fija extremos y es monótona", () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    let prev = 0;
    for (let t = 0.05; t <= 1; t += 0.05) {
      const v = easeInOutCubic(t);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
});
