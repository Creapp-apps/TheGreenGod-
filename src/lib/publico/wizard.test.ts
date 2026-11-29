import { describe, expect, it } from "vitest";
import { WIZARD_STEPS } from "./wizard";

describe("WIZARD_STEPS", () => {
  const internos = WIZARD_STEPS.flatMap((s) => (s.cta ? [s.cta.href] : [])).filter((h) =>
    h.startsWith("/"),
  );
  it("CTA internos apuntan a rutas públicas válidas", () => {
    for (const h of internos) expect(["/turnos", "/contacto"]).toContain(h);
  });
  it("la consulta médica reserva en /turnos", () => {
    expect(WIZARD_STEPS.find((s) => s.id === "consulta-medica")?.cta?.href).toBe("/turnos");
  });
});
