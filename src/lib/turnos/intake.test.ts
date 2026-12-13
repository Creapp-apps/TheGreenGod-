import { describe, expect, it } from "vitest";
import { ALL_FIELDS, SECTIONS, parseIntake, validateField, type IntakeValues } from "./intake";

const ok: IntakeValues = {
  nombre: "Ana María Gómez", dni: "30123456", whatsapp: "+5491123456789", sexo: "Femenino", nacimiento: "1990-05-20",
  domicilio: "Calle 123", cp: "1900", localidad: "La Plata", provincia: "Buenos Aires", email: "ana@mail.com", obraSocial: "sin cobertura",
  altura: "170", peso: "70,5", estudios: "Grado completo", ocupacion: "Docente",
};
const f = (id: string) => ALL_FIELDS.find((x) => x.id === id)!;

describe("validateField", () => {
  it("obligatorios vacíos", () => expect(validateField(f("nombre"), "  ")).toBe("Completá este dato."));
  it("opcionales vacíos pasan", () => expect(validateField(f("domicilioCultivo"), "")).toBeNull());
  it("dni", () => {
    expect(validateField(f("dni"), "30.123.456")).toBeNull();
    expect(validateField(f("dni"), "123")).not.toBeNull();
  });
  it("teléfono con formato argentino", () => {
    expect(validateField(f("whatsapp"), "+5491123456789")).toBeNull();
    expect(validateField(f("whatsapp"), "1123456789")).not.toBeNull();
  });
  it("fecha: no futura ni absurda", () => {
    expect(validateField(f("nacimiento"), "2999-01-01")).not.toBeNull();
    expect(validateField(f("nacimiento"), "1800-01-01")).not.toBeNull();
    expect(validateField(f("nacimiento"), "1990-05-20")).toBeNull();
  });
  it("fecha inexistente", () => expect(validateField(f("nacimiento"), "2026-02-31")).not.toBeNull());
  it("el teléfono se pide una sola vez (WhatsApp), sin teléfono adicional", () => {
    expect(ALL_FIELDS.some((x) => x.id === "telefonoAdicional")).toBe(false);
    expect(SECTIONS[0].fields.map((x) => x.id)).toEqual(expect.arrayContaining(["email", "obraSocial"]));
  });
  it("números con rango y coma decimal", () => {
    expect(validateField(f("peso"), "70,5")).toBeNull();
    expect(validateField(f("altura"), "17")).not.toBeNull();
    expect(validateField(f("altura"), "abc")).not.toBeNull();
  });
});

describe("parseIntake", () => {
  it("acepta datos válidos y normaliza", () => {
    const r = parseIntake({ consent: true, values: { ...ok, dni: "30.123.456", extra: "x" } })!;
    expect(r.values.dni).toBe("30123456");
    expect(r.values.peso).toBe("70.5");
    expect(r.values).not.toHaveProperty("extra");
  });
  it("rechaza faltantes, formas raras y largos excesivos", () => {
    expect(parseIntake(null)).toBeNull();
    expect(parseIntake({})).toBeNull();
    expect(parseIntake({ values: ok })).toBeNull(); // sin aceptación expresa
    expect(parseIntake({ consent: true, values: { ...ok, nombre: "" } })).toBeNull();
    expect(parseIntake({ consent: true, values: { ...ok, ocupacion: "x".repeat(500) } })).toBeNull();
    expect(parseIntake({ consent: true, values: { ...ok, nombre: { a: 1 } } })).toBeNull();
  });
});
