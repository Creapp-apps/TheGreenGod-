import { describe, expect, it } from "vitest";
import { INTAKE_MARK, intakeToAdmissionNotes } from "./intake-admission";

describe("intakeToAdmissionNotes", () => {
  const intake = { v: 1 as const, at: "2026-12-12T15:00:00Z", consent: true as const, values: { altura: "170", peso: "70.5", sexo: "Femenino", estudios: "Grado completo", ocupacion: "Docente", obraSocial: "sin cobertura", dni: "30123456", domicilio: "Calle 1" } };
  it("incluye lo clínico y calcula el IMC", () => {
    const t = intakeToAdmissionNotes(intake);
    expect(t).toContain(INTAKE_MARK);
    expect(t).toContain("Altura: 170 cm");
    expect(t).toContain("IMC 24,4");
    expect(t).toContain("Ocupación: Docente");
  });
  it("no copia DNI ni domicilio", () => {
    const t = intakeToAdmissionNotes(intake);
    expect(t).not.toContain("30123456");
    expect(t).not.toContain("Calle 1");
  });
  it("sin altura o peso no inventa el IMC", () => {
    expect(intakeToAdmissionNotes({ ...intake, values: { ocupacion: "x" } })).not.toContain("IMC");
  });
});
