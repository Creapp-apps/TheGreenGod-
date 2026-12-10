import { describe, expect, it } from "vitest";
import { BOARD_STEPS, CLOSED_STEPS, canMove, isOverdue, nextStep } from "./steps";

describe("canMove", () => {
  it("entre las tres columnas se mueve libremente: adelante, atrás y saltando", () => {
    expect(canMove("en_proceso", "en_revision_medica")).toEqual({ ok: true });
    expect(canMove("en_proceso", "reprocann_tramite")).toEqual({ ok: true });
    expect(canMove("reprocann_tramite", "en_revision_medica")).toEqual({ ok: true });
    expect(canMove("en_revision_medica", "en_proceso")).toEqual({ ok: true });
  });

  it("descartar se puede desde cualquier columna", () => {
    for (const s of BOARD_STEPS) expect(canMove(s, "descartada")).toEqual({ ok: true });
  });

  it("ser socio pide convertir (tiene su propio diálogo)", () => {
    expect(canMove("reprocann_tramite", "activa")).toEqual({ ok: true, needs: "convertir" });
  });

  it("desde pasos cerrados no se mueve nada", () => {
    expect(canMove("activa", "en_proceso")).toEqual({ ok: false, reason: "paso_cerrado" });
    expect(canMove("descartada", "en_proceso")).toEqual({ ok: false, reason: "paso_cerrado" });
  });

  it("mismo paso es inválido", () => {
    expect(canMove("en_proceso", "en_proceso")).toEqual({ ok: false, reason: "salto_invalido" });
  });
});

describe("nextStep / agrupaciones", () => {
  it("encadena las tres columnas y la última no tiene siguiente", () => {
    expect(nextStep("en_proceso")).toBe("en_revision_medica");
    expect(nextStep("en_revision_medica")).toBe("reprocann_tramite");
    expect(nextStep("reprocann_tramite")).toBeNull();
    expect(nextStep("activa")).toBeNull();
    expect(nextStep("descartada")).toBeNull();
  });

  it("separa tablero y cerradas", () => {
    expect(BOARD_STEPS).toEqual(["en_proceso", "en_revision_medica", "reprocann_tramite"]);
    expect(CLOSED_STEPS).toEqual(["activa", "descartada"]);
  });
});

describe("isOverdue", () => {
  it("solo vence una tarjeta abierta con fecha pasada (el tablero nuevo no fija fechas)", () => {
    const now = new Date("2026-12-10T00:00:00Z");
    expect(isOverdue({ step: "en_proceso", due_at: "2026-12-09T00:00:00Z" }, now)).toBe(true);
    expect(isOverdue({ step: "en_proceso", due_at: "2026-12-11T00:00:00Z" }, now)).toBe(false);
    expect(isOverdue({ step: "en_proceso", due_at: null }, now)).toBe(false);
    expect(isOverdue({ step: "activa", due_at: "2026-12-09T00:00:00Z" }, now)).toBe(false);
  });
});
