import { describe, expect, it } from "vitest";
import { CONSULT_MARK, consultationToAdmission, parseConsultation } from "./consultation";

const full = {
  motivo: "Dolor lumbar",
  diagnostico: "Lumbalgia crónica",
  indicaciones: "Aceite 2 veces por día",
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
  it("opciones inválidas se descartan y la experiencia con cannabis es texto libre", () => {
    const c = parseConsultation({ ...full, proximoControl: "nunca", cannabis: "Probó aceite hace 2 años, sin efectos adversos" }, true);
    expect(c?.values.proximoControl).toBeUndefined();
    expect(c?.values.cannabis).toBe("Probó aceite hace 2 años, sin efectos adversos");
  });
  it("no pide evaluación ni dolor/calidad de vida", () => {
    const c = parseConsultation({ ...full, evaluacion: "x", dolorPromedio: "7", calidadVida: "40" }, true);
    expect(c?.values).not.toHaveProperty("evaluacion");
    expect(c?.values).not.toHaveProperty("dolorPromedio");
    expect(c?.values).not.toHaveProperty("calidadVida");
  });
  it("rechaza lo que no es un objeto", () => {
    expect(parseConsultation("x", false)).toBeNull();
    expect(parseConsultation(null, false)).toBeNull();
  });
});

describe("consultationToAdmission", () => {
  it("mapea columnas de la admisión y deja el resto en las notas con marca", () => {
    const c = parseConsultation({ ...full, medicacion: "Ibuprofeno" }, true)!;
    const a = consultationToAdmission(c);
    expect(a).toMatchObject({ diagnosis: "Lumbalgia crónica", medications: "Ibuprofeno", baseline_pain_avg: null, baseline_pain_worst: null, baseline_qol: null });
    expect(a.notes).toContain(CONSULT_MARK);
    expect(a.notes).toContain("Motivo: Dolor lumbar");
  });
});
