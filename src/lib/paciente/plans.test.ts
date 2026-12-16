import { describe, expect, it } from "vitest";
import { DEFAULT_PLANS, offeredPlans, parsePlans } from "./plans";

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
