import { describe, expect, it } from "vitest";
import { collectEffects, filterStrains, parseTags, slugify, strainSchema, type Strain } from "./strain";

const mk = (o: Partial<Strain>): Strain => ({
  id: "1", slug: "a", name: "A", type: "hibrida", description: null, lineage: null, thc_pct: null, thc_pct_max: null, cbd_pct: null, cbd_pct_max: null,
  terpenes: [], effects: [], uses: [], flavors: [], image_url: null, images: [], profile: null, published: true, unavailable: false, sort_order: 0, ...o,
});

describe("slugify / parseTags", () => {
  it("normaliza acentos y símbolos", () => {
    expect(slugify("Blue Dream #2")).toBe("blue-dream-2");
    expect(slugify("Árbol Ñandú")).toBe("arbol-nandu");
  });
  it("separa, recorta y deduplica", () => {
    expect(parseTags("Relajante, relajante ;  Sedante\n")).toEqual(["Relajante", "Sedante"]);
  });
});

describe("strainSchema", () => {
  const base = { name: "Blue Dream", type: "hibrida" };
  it("acepta mínimos y normaliza vacíos", () => {
    const r = strainSchema.safeParse({ ...base, description: "  ", thc_pct: "", cbd_pct: "0,5" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.description).toBeNull();
      expect(r.data.thc_pct).toBeNull();
      expect(r.data.cbd_pct).toBe(0.5);
      expect(r.data.published).toBe(false);
    }
  });
  it("ya no maneja desde_plan: el acceso por plan se define en cada plan", () => {
    const r = strainSchema.safeParse({ ...base, desde_plan: "3" });
    expect(r.success).toBe(true);
    if (r.success) expect("desde_plan" in r.data).toBe(false);
  });
  it("rechaza porcentajes fuera de rango y tipo inválido", () => {
    expect(strainSchema.safeParse({ ...base, thc_pct: 120 }).success).toBe(false);
    expect(strainSchema.safeParse({ ...base, type: "otra" }).success).toBe(false);
  });
});

describe("filtros", () => {
  const list = [
    mk({ id: "1", name: "Alfa", type: "indica", effects: ["Relajante", "Sedante"] }),
    mk({ id: "2", name: "Beta", type: "sativa", effects: ["Energizante"], flavors: ["Limón"] }),
  ];
  it("filtra por tipo, efecto y texto", () => {
    expect(filterStrains(list, { type: "indica" }).map((s) => s.id)).toEqual(["1"]);
    expect(filterStrains(list, { effects: ["relajante"] }).map((s) => s.id)).toEqual(["1"]);
    expect(filterStrains(list, { q: "limón" }).map((s) => s.id)).toEqual(["2"]);
    expect(filterStrains(list, {})).toHaveLength(2);
  });
  it("junta efectos por frecuencia", () => {
    expect(collectEffects([...list, mk({ id: "3", effects: ["Relajante"] })])[0]).toBe("Relajante");
  });
});

describe("rangos de THC/CBD", () => {
  const base = { name: "Blue", type: "hibrida" as const };
  it("formatPct", async () => {
    const { formatPct } = await import("./strain");
    expect(formatPct(18, 25)).toBe("18%–25%");
    expect(formatPct(18, null)).toBe("18%");
    expect(formatPct(0.5, 1)).toBe("0,5%–1%");
    expect(formatPct(null, null)).toBeNull();
  });
  it("acepta un rango válido", () => {
    const r = strainSchema.safeParse({ ...base, thc_pct: "18", thc_pct_max: "25" });
    expect(r.success).toBe(true);
  });
  it("rechaza máximo menor que el mínimo o sin mínimo", () => {
    expect(strainSchema.safeParse({ ...base, thc_pct: "20", thc_pct_max: "10" }).success).toBe(false);
    expect(strainSchema.safeParse({ ...base, cbd_pct_max: "5" }).success).toBe(false);
  });
});
