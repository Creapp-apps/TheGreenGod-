import { describe, expect, test } from "vitest";
import { PROVINCES, aggregateByProvince, normalizeProvince, parseAddressJurisdiction, provinceName } from "./jurisdiction";

describe("normalizeProvince", () => {
  test.each([
    ["Neuquén", "NQ"], ["neuquen", "NQ"], ["NEUQUÉN", "NQ"], ["Provincia de Córdoba", "CB"], ["Río Negro", "RN"], ["rio negro", "RN"],
    ["CABA", "CABA"], ["Capital Federal", "CABA"], ["Ciudad Autónoma de Buenos Aires", "CABA"], ["C.A.B.A.", "CABA"],
    ["Buenos Aires", "BA"], ["bs as", "BA"], ["Bs. As.", "BA"], ["Pcia. de Buenos Aires", "BA"],
    ["Tierra del Fuego", "TF"], ["Santiago del Estero", "SE"], ["Santa Fe", "SF"], ["Santa Cruz", "SC"], ["Tucumán", "TM"],
  ])("%s → %s", (raw, code) => expect(normalizeProvince(raw)).toBe(code));
  test("texto desconocido, vacío o null → null", () => {
    expect(normalizeProvince("Narnia")).toBeNull();
    expect(normalizeProvince("")).toBeNull();
    expect(normalizeProvince(null)).toBeNull();
  });
  test("hay 24 jurisdicciones y cada código tiene nombre", () => {
    expect(PROVINCES).toHaveLength(24);
    expect(provinceName("NQ")).toBe("Neuquén");
  });
});

describe("parseAddressJurisdiction", () => {
  test("toma la provincia y la localidad anterior de una dirección con comas", () => {
    expect(parseAddressJurisdiction("Av. Argentina 1234, Neuquén, Neuquén")).toEqual({ province: "NQ", locality: "Neuquén" });
    expect(parseAddressJurisdiction("Belgrano 55, Cipolletti, Río Negro")).toEqual({ province: "RN", locality: "Cipolletti" });
  });
  test("del texto de envío del pedido se usa solo el último tramo (la dirección)", () => {
    expect(parseAddressJurisdiction("Thomás Quiroga · DNI 46982196 · 2804018898 · t@x.com · San Martín 10, Trelew, Chubut")).toEqual({ province: "CH", locality: "Trelew" });
  });
  test("sin provincia reconocible → null, sin romper", () => {
    expect(parseAddressJurisdiction("calle falsa 123")).toEqual({ province: null, locality: null });
    expect(parseAddressJurisdiction(null)).toEqual({ province: null, locality: null });
  });
});

describe("aggregateByProvince", () => {
  test("cuenta por provincia, normaliza alias y manda lo desconocido a sin_dato", () => {
    const rows = [{ province: "Neuquén" }, { province: "neuquen" }, { province: "NEUQUÉN" }, { province: "bs as" }, { province: null }, { province: "Narnia" }];
    const r = aggregateByProvince(rows, 3);
    expect(r.find((x) => x.code === "NQ")).toMatchObject({ count: 3, hidden: false });
    expect(r.find((x) => x.code === "sin_dato")).toMatchObject({ count: 3, hidden: false });
    expect(r).toHaveLength(25);
  });
  test("las celdas con pocos casos se ocultan (no se revela dónde vive cada socio)", () => {
    const r = aggregateByProvince([{ province: "Chubut" }, { province: "Chubut" }], 3);
    expect(r.find((x) => x.code === "CH")).toEqual({ code: "CH", count: 0, hidden: true });
  });
  test("lo ocultado se suma a «sin dato»: no se puede restar para saber cuántos eran", () => {
    const r = aggregateByProvince([{ province: "Chubut" }, { province: "Chubut" }, { province: null }], 3);
    expect(r.find((x) => x.code === "sin_dato")!.count).toBe(3);
  });
  test("lista vacía: todo en cero y nada oculto", () => {
    const r = aggregateByProvince([], 3);
    expect(r.every((x) => x.count === 0 && !x.hidden)).toBe(true);
  });
});
