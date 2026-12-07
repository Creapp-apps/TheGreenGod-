import { describe, expect, it } from "vitest";
import { DEFAULT_PLAN } from "./plan";
import { BOARD_STEPS, CLOSED_STEPS, canMove, dueAt, isOverdue, nextStep } from "./steps";

describe("canMove", () => {
  it("avanzar de a un paso es válido", () => {
    expect(canMove("por_contactar", "contactada", true)).toEqual({ ok: true });
  });

  it("saltear pasos es inválido", () => {
    expect(canMove("por_contactar", "condiciones_aceptadas", true)).toEqual({ ok: false, reason: "salto_invalido" });
  });

  it("hacia condiciones_aceptadas pide convertir, y exige plan configurado", () => {
    expect(canMove("contactada", "condiciones_aceptadas", true)).toEqual({ ok: true, needs: "convertir" });
    expect(canMove("contactada", "condiciones_aceptadas", false)).toEqual({ ok: false, reason: "plan_sin_configurar" });
  });

  it("hacia alta_pagada pide el pago", () => {
    expect(canMove("condiciones_aceptadas", "alta_pagada", true)).toEqual({ ok: true, needs: "pago_alta" });
  });

  it("activa no se alcanza a mano", () => {
    expect(canMove("alta_pagada", "activa", true)).toEqual({ ok: false, reason: "salto_invalido" });
  });

  it("retroceso solo de contactada a por_contactar", () => {
    expect(canMove("contactada", "por_contactar", true)).toEqual({ ok: true });
    expect(canMove("alta_pagada", "contactada", true)).toEqual({ ok: false, reason: "retroceso_con_pago" });
    expect(canMove("condiciones_aceptadas", "contactada", true)).toEqual({ ok: false, reason: "salto_invalido" });
  });

  it("descartar hasta antes de cobrar el alta (con plata en caja ya no)", () => {
    expect(canMove("por_contactar", "descartada", true)).toEqual({ ok: true });
    expect(canMove("contactada", "descartada", true)).toEqual({ ok: true });
    expect(canMove("condiciones_aceptadas", "descartada", true)).toEqual({ ok: true });
    expect(canMove("alta_pagada", "descartada", true)).toEqual({ ok: false, reason: "salto_invalido" });
  });

  it("desde pasos cerrados no se mueve nada", () => {
    expect(canMove("activa", "contactada", true)).toEqual({ ok: false, reason: "paso_cerrado" });
    expect(canMove("descartada", "por_contactar", true)).toEqual({ ok: false, reason: "paso_cerrado" });
  });

  it("mismo paso es inválido", () => {
    expect(canMove("contactada", "contactada", true)).toEqual({ ok: false, reason: "salto_invalido" });
  });
});

describe("nextStep / agrupaciones", () => {
  it("encadena los pasos del tablero y termina en activa", () => {
    expect(nextStep("por_contactar")).toBe("contactada");
    expect(nextStep("alta_pagada")).toBe("activa");
    expect(nextStep("activa")).toBeNull();
    expect(nextStep("descartada")).toBeNull();
  });

  it("separa tablero y cerradas", () => {
    expect(BOARD_STEPS).toEqual(["por_contactar", "contactada", "condiciones_aceptadas", "alta_pagada"]);
    expect(CLOSED_STEPS).toEqual(["activa", "descartada"]);
  });
});

describe("dueAt / isOverdue", () => {
  const from = new Date("2026-12-01T12:00:00Z");

  it("suma los días del plan para el paso", () => {
    const plan = { ...DEFAULT_PLAN, vencimientos_dias: { ...DEFAULT_PLAN.vencimientos_dias, por_contactar: 3 } };
    expect(dueAt("por_contactar", plan, from)?.toISOString()).toBe("2026-12-04T12:00:00.000Z");
  });

  it("los pasos cerrados no vencen", () => {
    expect(dueAt("activa", DEFAULT_PLAN, from)).toBeNull();
    expect(dueAt("descartada", DEFAULT_PLAN, from)).toBeNull();
  });

  it("isOverdue", () => {
    const now = new Date("2026-12-10T00:00:00Z");
    expect(isOverdue({ step: "contactada", due_at: "2026-12-09T00:00:00Z" }, now)).toBe(true);
    expect(isOverdue({ step: "contactada", due_at: "2026-12-11T00:00:00Z" }, now)).toBe(false);
    expect(isOverdue({ step: "contactada", due_at: null }, now)).toBe(false);
    expect(isOverdue({ step: "activa", due_at: "2026-12-09T00:00:00Z" }, now)).toBe(false);
  });
});
