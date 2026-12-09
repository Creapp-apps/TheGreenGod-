import { describe, expect, it } from "vitest";
import { DEFAULT_PLAN, formatArs, isPlanConfigured, parsePlan, renderMensaje } from "./plan";

describe("parsePlan", () => {
  it("devuelve el plan por defecto con datos vacíos", () => {
    expect(parsePlan(null)).toEqual(DEFAULT_PLAN);
    expect(parsePlan("basura")).toEqual(DEFAULT_PLAN);
  });

  it("acepta montos como string numérico e ignora los negativos", () => {
    const p = parsePlan({ alta_monto: "40000", expensa_monto: -5 });
    expect(p.alta_monto).toBe(40000);
    expect(p.expensa_monto).toBeNull();
  });

  it("vuelve al default si los vencimientos salen de 1–30 días", () => {
    const p = parsePlan({ vencimientos_dias: { por_contactar: 0, contactada: 99, condiciones_aceptadas: 5, alta_pagada: "x" } });
    expect(p.vencimientos_dias).toEqual({ por_contactar: 2, contactada: 2, condiciones_aceptadas: 5, alta_pagada: 2 });
  });

  it("descarta un mensaje de más de 600 caracteres", () => {
    expect(parsePlan({ mensaje: "a".repeat(601) }).mensaje).toBe(DEFAULT_PLAN.mensaje);
  });

  it("período: siempre mensual", () => {
    expect(parsePlan({ expensa_periodo: "anual" }).expensa_periodo).toBe("mensual");
    expect(parsePlan({ expensa_periodo: "semanal" }).expensa_periodo).toBe("mensual");
  });
});

describe("isPlanConfigured / formatArs", () => {
  it("exige alta y expensa", () => {
    expect(isPlanConfigured(DEFAULT_PLAN)).toBe(false);
    expect(isPlanConfigured({ ...DEFAULT_PLAN, alta_monto: 40000 })).toBe(false);
    expect(isPlanConfigured({ ...DEFAULT_PLAN, alta_monto: 40000, expensa_monto: 60000 })).toBe(true);
  });

  it("formatea pesos con punto de miles", () => {
    expect(formatArs(40000)).toBe("$40.000");
    expect(formatArs(1250000)).toBe("$1.250.000");
  });
});

describe("renderMensaje", () => {
  const plan = { ...DEFAULT_PLAN, alta_monto: 40000, expensa_monto: 60000 };

  it("reemplaza nombre, alta y expensa", () => {
    const m = renderMensaje(plan, { nombre: "Micaela" });
    expect(m).toContain("Micaela");
    expect(m).toContain("$40.000");
    expect(m).toContain("$60.000");
  });

  it("incluye el descuento solo si el alta es descontable", () => {
    expect(renderMensaje({ ...plan, alta_descontable: true }, { nombre: "A" })).toContain("El alta se descuenta de tu primera membresía mensual.");
    const sin = renderMensaje({ ...plan, alta_descontable: false }, { nombre: "A" });
    expect(sin).not.toContain("descuenta");
    expect(sin).not.toMatch(/\n{3,}/);
  });

  it("con el plan sin configurar no deja null ni llaves", () => {
    const m = renderMensaje(DEFAULT_PLAN, { nombre: "A" });
    expect(m).not.toContain("null");
    expect(m).not.toMatch(/[{}]/);
  });
});
