import { describe, expect, it } from "vitest";
import { DATOS_TABS, seccionesDe } from "./datos-tabs";

const sec = (title: string) => ({ title, rows: [["k", "v"]] as [string, string][] });

describe("pestañas de «Mis datos»", () => {
  it("son cuatro, en este orden", () => {
    expect(DATOS_TABS.map((t) => t.label)).toEqual(["Datos personales", "Reprocann", "Información clínica", "Documentación"]);
  });
  it("cada sección va a su pestaña; «En la asociación» se suma a Datos personales", () => {
    const todas = [sec("Datos personales"), sec("REPROCANN"), sec("Datos clínicos"), sec("En la asociación")];
    expect(seccionesDe("personales", todas).map((s) => s.title)).toEqual(["Datos personales", "En la asociación"]);
    expect(seccionesDe("reprocann", todas).map((s) => s.title)).toEqual(["REPROCANN"]);
    expect(seccionesDe("clinica", todas).map((s) => s.title)).toEqual(["Datos clínicos"]);
  });
  it("la pestaña Documentación no tiene secciones de datos", () => {
    expect(seccionesDe("documentacion", [sec("Datos personales")])).toEqual([]);
  });
  it("una pestaña sin datos devuelve lista vacía", () => {
    expect(seccionesDe("clinica", [sec("Datos personales")])).toEqual([]);
  });
});
