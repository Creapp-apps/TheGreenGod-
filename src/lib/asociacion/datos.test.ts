import { describe, expect, test } from "vitest";
import { draftToAsociacionDatos } from "./datos";

const DRAFT: Record<string, string> = {
  nombre: "Ana", apellido: "García", fecha_nacimiento: "1992-01-01", edad: "34", dni: "30123456",
  email: "ana@x.com", telefono: "5491100000000", codigo_vinculacion: "geQaSJR596596", numero_tramite: "123456",
  domicilio: "Av. Siempreviva 742", localidad: "Olivos", provincia: "Buenos Aires",
  medico_tratante: "Dra. Prueba", medico_matricula: "MN 12345", diagnostico: "Dolor crónico",
};

describe("draftToAsociacionDatos", () => {
  test("borrador completo: datos con edad numérica", () => {
    expect(draftToAsociacionDatos(DRAFT)).toMatchObject({ nombre: "Ana", edad: 34, consentimiento: true });
  });
  test("borrador vacío o incompleto: null", () => {
    expect(draftToAsociacionDatos({})).toBeNull();
    const { diagnostico: _d, ...sinDiag } = DRAFT;
    void _d;
    expect(draftToAsociacionDatos(sinDiag)).toBeNull();
  });
  test("email que zod rechaza: null", () => {
    expect(draftToAsociacionDatos({ ...DRAFT, email: "juan@gmail.com." })).toBeNull();
  });
});
