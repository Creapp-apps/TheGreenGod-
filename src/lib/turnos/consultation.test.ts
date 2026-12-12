import { describe, expect, it } from "vitest";
import { CONSULT_MARK, consultationToAdmission, parseConsultation } from "./consultation";

const full = {
  motivo: "Dolor lumbar",
  diagnostico: "Lumbalgia crónica",
  evaluacion: "Candidato",
  indicaciones: "Aceite 2 veces por día",
  reprocann: "Sí",
};

describe("parseConsultation", () => {
  it("borrador: acepta datos parciales y descarta campos desconocidos", () => {
    const c = parseConsultation({ motivo: " Dolor ", hack: "x" }, false);
    expect(c?.values).toEqual({ motivo: "Dolor" });
    expect(c?.done).toBe(false);
  });
  it("al finalizar exige los obligatorios de todos los pasos", () => {
    expect(parseConsultation({ motivo: "x" }, true)).toBeNull();
    expect(parseConsultation(full, true)?.done).toBe(true);
  });
  it("escalas fuera de rango y opciones inválidas se descartan", () => {
    const c = parseConsultation({ ...full, dolorPromedio: "11", calidadVida: "80", proximoControl: "nunca", cannabis: "Nunca consumió" }, true);
    expect(c?.values.dolorPromedio).toBeUndefined();
    expect(c?.values.calidadVida).toBe("80");
    expect(c?.values.proximoControl).toBeUndefined();
    expect(c?.values.cannabis).toBe("Nunca consumió");
  });
  it("rechaza lo que no es un objeto", () => {
    expect(parseConsultation("x", false)).toBeNull();
    expect(parseConsultation(null, false)).toBeNull();
  });
});

describe("consultationToAdmission", () => {
  it("mapea columnas de la admisión y deja el resto en las notas con marca", () => {
    const c = parseConsultation({ ...full, dolorPromedio: "7", dolorPeor: "9", calidadVida: "40", medicacion: "Ibuprofeno" }, true)!;
    const a = consultationToAdmission(c);
    expect(a).toMatchObject({ diagnosis: "Lumbalgia crónica", medications: "Ibuprofeno", baseline_pain_avg: 7, baseline_pain_worst: 9, baseline_qol: 40 });
    expect(a.notes).toContain(CONSULT_MARK);
    expect(a.notes).toContain("Motivo: Dolor lumbar");
  });
});
