import { describe, expect, test } from "vitest";
import { completeStep, parseWizard, serializeWizard, type WizardState } from "./wizard-state";

describe("wizard-state", () => {
  test("nulo o corrupto -> pregunta", () => {
    expect(parseWizard(null, 7)).toEqual({ phase: "pregunta" });
    expect(parseWizard("basura{", 7)).toEqual({ phase: "pregunta" });
    expect(parseWizard('{"phase":"otra"}', 7)).toEqual({ phase: "pregunta" });
  });
  test("round-trip de pasos", () => {
    const s: WizardState = { phase: "pasos", step: 2, done: [0, 1] };
    expect(parseWizard(serializeWizard(s), 7)).toEqual(s);
  });
  test("step fuera de rango se acota", () => {
    expect(parseWizard('{"phase":"pasos","step":99,"done":[0]}', 7)).toEqual({ phase: "pasos", step: 6, done: [0] });
    expect(parseWizard('{"phase":"pasos","step":-3,"done":[]}', 7)).toEqual({ phase: "pasos", step: 0, done: [] });
  });
  test("reservar con código válido se conserva; inválido -> codigo", () => {
    expect(parseWizard('{"phase":"reservar","code":"AB12CD34EF567"}', 7)).toEqual({ phase: "reservar", code: "AB12CD34EF567" });
    expect(parseWizard('{"phase":"reservar","code":"x"}', 7)).toEqual({ phase: "codigo" });
  });
});

describe("completeStep", () => {
  test("marca hecho y avanza en un solo estado", () => {
    expect(completeStep({ phase: "pasos", step: 0, done: [] }, 0, 7)).toEqual({ phase: "pasos", step: 1, done: [0] });
    expect(completeStep({ phase: "pasos", step: 1, done: [0] }, 1, 7)).toEqual({ phase: "pasos", step: 2, done: [0, 1] });
  });
  test("el último paso pasa a ingresar el código", () => {
    expect(completeStep({ phase: "pasos", step: 6, done: [0, 1, 2, 3, 4, 5] }, 6, 7)).toEqual({ phase: "codigo" });
  });
});
