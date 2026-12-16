import { describe, expect, it } from "vitest";
import { applyDiscount, consecutiveMonths, DEFAULT_PLANS, offeredPlans, parsePermanencia, parsePlans, permanenceDiscount } from "./plans";

describe("parsePlans", () => {
  it("sin datos devuelve los cuatro planes por defecto, sin cuota", () => {
    const p = parsePlans(null);
    expect(p.map((x) => [x.slug, x.gramos, x.cuota])).toEqual([["bronce", 10, null], ["plata", 20, null], ["oro", 30, null], ["thegreengod", 40, null]]);
    expect(p.map((x) => x.rank)).toEqual([1, 2, 3, 4]);
  });
  it("conserva lo guardado y completa el resto con los defaults", () => {
    const p = parsePlans([{ slug: "plata", cuota: 90000 }]);
    const plata = p.find((x) => x.slug === "plata")!;
    expect(plata.gramos).toBe(20);
    expect(plata.cuota).toBe(90000);
    expect(p).toHaveLength(4);
  });
  it("lo inválido cae a los defaults", () => {
    expect(parsePlans("x")).toEqual(DEFAULT_PLANS);
    expect(parsePlans([{ slug: "oro", gramos: -5, cuota: -1 }]).find((x) => x.slug === "oro")).toMatchObject({ gramos: 30, cuota: null });
  });
});

describe("offeredPlans", () => {
  it("solo ofrece los que tienen cuota mayor a cero", () => {
    const p = parsePlans([{ slug: "bronce", cuota: 50000 }, { slug: "plata", cuota: 0 }]);
    expect(offeredPlans(p).map((x) => x.slug)).toEqual(["bronce"]);
  });
});

describe("consecutiveMonths", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  it("cuenta los meses seguidos que terminan en el mes anterior", () => {
    expect(consecutiveMonths(["2026-09", "2026-10", "2026-11"], now)).toBe(3);
  });
  it("el mes en curso no cuenta (evita descuentos por pedir dos veces el mismo mes)", () => {
    expect(consecutiveMonths(["2026-11", "2026-12"], now)).toBe(1);
  });
  it("un hueco corta la racha; sin el mes anterior es 0", () => {
    expect(consecutiveMonths(["2026-08", "2026-09", "2026-11"], now)).toBe(1);
    expect(consecutiveMonths(["2026-09", "2026-10"], now)).toBe(0);
    expect(consecutiveMonths([], now)).toBe(0);
  });
  it("cruza el año y no duplica meses repetidos", () => {
    expect(consecutiveMonths(["2026-11", "2026-11", "2026-10"], new Date("2026-12-01T03:00:00Z"))).toBe(2);
    expect(consecutiveMonths(["2025-12"], new Date("2026-01-10T12:00:00Z"))).toBe(1);
  });
});

describe("permanenceDiscount", () => {
  const steps = [{ desde: 3, pct: 3 }, { desde: 6, pct: 5 }, { desde: 12, pct: 8 }];
  it("toma el escalón más alto alcanzado", () => {
    expect(permanenceDiscount(0, steps)).toBe(0);
    expect(permanenceDiscount(2, steps)).toBe(0);
    expect(permanenceDiscount(3, steps)).toBe(3);
    expect(permanenceDiscount(6, steps)).toBe(5);
    expect(permanenceDiscount(40, steps)).toBe(8);
  });
  it("sin escalones configurados no hay descuento", () => {
    expect(permanenceDiscount(12, [])).toBe(0);
    expect(parsePermanencia(null)).toEqual([]);
    expect(parsePermanencia([{ desde: 3, pct: 3 }, { desde: 0, pct: 5 }, { desde: 6, pct: 150 }, "x"])).toEqual([{ desde: 3, pct: 3 }]);
  });
});

describe("applyDiscount", () => {
  it("aplica el porcentaje y redondea a pesos", () => {
    expect(applyDiscount(90000, 5)).toBe(85500);
    expect(applyDiscount(33333, 3)).toBe(32333);
  });
  it("la cuota nunca queda en cero o negativa", () => {
    expect(applyDiscount(1000, 100)).toBe(1);
    expect(applyDiscount(1000, 0)).toBe(1000);
  });
});
