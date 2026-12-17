import { describe, expect, it } from "vitest";
import { sellosGanados } from "./artes";
import { applyDiscount, consecutiveMonths, DEFAULT_PLANS, nuevoPlan, offeredPlans, parsePermanencia, parsePlans, permanenceDiscount, planIncluye, validarPlanes } from "./plans";

describe("parsePlans", () => {
  it("sin datos guardados devuelve los cuatro planes por defecto, sin cuota ni genéticas", () => {
    const p = parsePlans(null);
    expect(p.map((x) => [x.slug, x.gramos, x.cuota, x.geneticas])).toEqual([["bronce", 10, null, []], ["plata", 20, null, []], ["oro", 30, null, []], ["thegreengod", 40, null, []]]);
  });
  it("una lista guardada vacía NO resucita los planes por defecto", () => {
    expect(parsePlans([])).toEqual([]);
  });
  it("la lista guardada define los planes: solo los que están", () => {
    const p = parsePlans([{ slug: "plata", cuota: 90000, geneticas: ["g1"] }]);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ slug: "plata", gramos: 20, cuota: 90000, geneticas: ["g1"] });
  });
  it("lo inválido cae a los defaults del mismo slug", () => {
    expect(parsePlans("x")).toEqual(DEFAULT_PLANS);
    expect(parsePlans([{ slug: "oro", gramos: -5, cuota: -1, geneticas: [] }])[0]).toMatchObject({ gramos: 30, cuota: null });
  });
  it("un plan viejo sin geneticas recibe las de la regla vieja (desde_plan vacío o ≤ su nivel)", () => {
    const strains = [{ id: "a", desde_plan: null }, { id: "b", desde_plan: 3 }, { id: "c", desde_plan: 4 }];
    expect(parsePlans([{ slug: "oro", nombre: "Oro" }], strains)[0].geneticas).toEqual(["a", "b"]);
    expect(parsePlans([{ slug: "bronce" }], strains)[0].geneticas).toEqual(["a"]);
  });
  it("un plan propio sin geneticas queda sin genéticas", () => {
    expect(parsePlans([{ slug: "plan-abc123", nombre: "Mío", gramos: 10, cuota: 5000 }], [{ id: "a", desde_plan: null }])[0].geneticas).toEqual([]);
  });
  it("una entrada sin nombre válido y sin default se omite", () => {
    expect(parsePlans([{ slug: "plan-x" }])).toEqual([]);
  });
});

describe("arte del plan", () => {
  it("los planes por defecto traen su ilustración: bronce jardín, plata laboratorio, oro cosecha, thegreengod leyenda", () => {
    expect(parsePlans(null).map((p) => p.arte)).toEqual(["jardin", "laboratorio", "cosecha", "leyenda"]);
  });
  it("un plan guardado sin arte usa el de su slug por defecto; uno propio queda sin arte (tarjeta clásica)", () => {
    const p = parsePlans([{ slug: "oro", nombre: "Oro" }, { slug: "plan-abc123", nombre: "Mío", gramos: 10, cuota: null }]);
    expect(p.map((x) => x.arte)).toEqual(["cosecha", null]);
  });
  it("conserva el arte guardado y descarta uno inválido", () => {
    expect(parsePlans([{ slug: "plata", arte: "leyenda" }])[0].arte).toBe("leyenda");
    expect(parsePlans([{ slug: "plata", arte: "otra" }])[0].arte).toBe("laboratorio");
    expect(parsePlans([{ slug: "plata", arte: null }])[0].arte).toBeNull();
  });
  it("nuevoPlan nace con arte jardín", () => {
    expect(nuevoPlan([]).arte).toBe("jardin");
  });
  it("validarPlanes acepta arte válido o null y rechaza otro", () => {
    const base = { slug: "p1", nombre: "Uno", gramos: 10, cuota: null, tono: "oro", beneficios: [], geneticas: [] };
    const ok = validarPlanes([{ ...base, arte: "cosecha" }, { ...base, slug: "p2", nombre: "Dos", arte: null }], new Set());
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.plans.map((x) => x.arte)).toEqual(["cosecha", null]);
    const bad = validarPlanes([{ ...base, arte: "otra" }], new Set());
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.fieldErrors["p1.arte"]).toBeTruthy();
  });
});

describe("sellosGanados", () => {
  it("uno por mes seguido, sin pasarse del total ni bajar de cero", () => {
    expect([0, 2, 5, 9, -3, NaN].map((m) => sellosGanados(m))).toEqual([0, 2, 5, 5, 0, 0]);
    expect(sellosGanados(3, 2)).toBe(2);
  });
});

describe("planIncluye", () => {
  it("incluye solo lo listado", () => {
    expect(planIncluye({ geneticas: ["a"] }, "a")).toBe(true);
    expect(planIncluye({ geneticas: ["a"] }, "b")).toBe(false);
  });
});

describe("nuevoPlan", () => {
  it("nace sin cuota ni genéticas y con slug único", () => {
    const base = parsePlans(null);
    const n = nuevoPlan(base);
    expect(n).toMatchObject({ nombre: "Plan nuevo", gramos: 10, cuota: null, geneticas: [], beneficios: [] });
    expect(base.map((p) => p.slug)).not.toContain(n.slug);
    expect(n.slug).toMatch(/^plan-[a-z0-9]{6}$/);
  });
});

describe("validarPlanes", () => {
  const ids = new Set(["g1", "g2"]);
  const plan = (o: Record<string, unknown> = {}) => ({ slug: "p1", nombre: "Uno", gramos: 10, cuota: 50000, tono: "oro", beneficios: ["x"], geneticas: ["g1"], ...o });
  it("acepta un plan válido y descarta ids de genéticas que no existen", () => {
    const r = validarPlanes([plan({ geneticas: ["g1", "zzz"] })], ids);
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect(r.plans[0].geneticas).toEqual(["g1"]);
  });
  it("lista vacía es válida", () => {
    expect(validarPlanes([], ids)).toEqual({ ok: true, plans: [] });
  });
  it("nombres repetidos sin importar mayúsculas se rechazan", () => {
    const r = validarPlanes([plan({ slug: "a", nombre: "Oro" }), plan({ slug: "b", nombre: "oro" })], ids);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors["b.nombre"] ?? r.fieldErrors.planes).toBeTruthy();
  });
  it("más de 12 planes se rechaza", () => {
    const many = Array.from({ length: 13 }, (_, i) => plan({ slug: `p${i}`, nombre: `N${i}` }));
    const r = validarPlanes(many, ids);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors.planes).toBeTruthy();
  });
  it("con cuota y sin genéticas se rechaza; sin cuota y sin genéticas es válido", () => {
    const r = validarPlanes([plan({ geneticas: [] })], ids);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors["p1.geneticas"]).toBeTruthy();
    expect(validarPlanes([plan({ geneticas: [], cuota: null })], ids).ok).toBe(true);
  });
  it("una cuota con solo genéticas desconocidas cuenta como sin genéticas", () => {
    const r = validarPlanes([plan({ geneticas: ["zzz"] })], ids);
    expect(r.ok).toBe(false);
  });
  it("gramos fuera de rango o no múltiplos de 0,5, nombre vacío y cuota inválida se rechazan", () => {
    for (const [o, key] of [[{ gramos: 0.3 }, "p1.gramos"], [{ gramos: 41 }, "p1.gramos"], [{ nombre: " " }, "p1.nombre"], [{ cuota: -1 }, "p1.cuota"]] as const) {
      const r = validarPlanes([plan(o)], ids);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.fieldErrors[key]).toBeTruthy();
    }
  });
  it("slug repetido se rechaza", () => {
    expect(validarPlanes([plan({ nombre: "A" }), plan({ nombre: "B" })], ids).ok).toBe(false);
  });
  it("no es un arreglo: se rechaza", () => {
    expect(validarPlanes("x", ids).ok).toBe(false);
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
