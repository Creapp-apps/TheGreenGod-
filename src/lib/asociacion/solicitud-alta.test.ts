import { describe, expect, test } from "vitest";
import type { DjPatient } from "./declaracion-jurada";
import { buildSolicitudAlta, saPlainText, SA_VERSION } from "./solicitud-alta";
import { EMPTY_ORG, type OrgSettings } from "@/lib/org/settings";

const patient: DjPatient = {
  nombre: "Ana",
  apellido: "Prueba",
  dni: "30111222",
  domicilio: "Calle Falsa 123",
  localidad: "Olivos",
  provincia: "Buenos Aires",
  medico_tratante: "Dr. Ejemplo",
  medico_matricula: "99999",
  diagnostico: "dolor lumbar crónico",
  codigo_vinculacion: "ABC123",
};
const org: OrgSettings = { ...EMPTY_ORG, legal_name: "Asociación de Prueba", cuit: "20-12345678-6" };
const signedAt = new Date("2026-11-30T15:00:00Z");

function build(p: DjPatient = patient) {
  const r = buildSolicitudAlta(p, org, signedAt);
  if (!r.ok) throw new Error("debía armarse");
  return r.doc;
}

describe("buildSolicitudAlta", () => {
  test("falla si faltan razón social o CUIT en Ajustes", () => {
    expect(buildSolicitudAlta(patient, EMPTY_ORG, signedAt)).toEqual({ ok: false, error: "org_incompleta" });
    expect(buildSolicitudAlta(patient, { ...org, cuit: null }, signedAt).ok).toBe(false);
  });

  test("llena la ONG y la fecha donde el modelo tiene espacios en blanco", () => {
    const d = build();
    expect(d.paragraphs[0]).toBe("Buenos Aires, 30 de noviembre de 2026.");
    expect(d.paragraphs[1]).toBe("COMISIÓN DIRECTIVA Asociación de Prueba");
    expect(d.paragraphs[2]).toBe("S/D");
    expect(d.paragraphs[3]).toContain("categoría socio adherente a Asociación de Prueba. Para ello adjunto");
  });

  test("los párrafos del abogado van literales", () => {
    const d = build();
    expect(d.paragraphs).toHaveLength(7);
    expect(d.paragraphs[5]).toBe(
      "Me comprometo a no ceder bajo ningún título a terceros la medicina dispensada y a dejar indemne frente a eventuales investigaciones penales a la asociación y a la totalidad de sus miembros.",
    );
    expect(d.paragraphs[6]).toBe("Declaro que he tenido acceso al reglamento interno de la asociación y comprendo mis obligaciones y derechos como socio adherente.");
  });

  test("título, versión, sin cierre y firma con el código de vinculación", () => {
    const d = build();
    expect(d.title).toBe("NOTA DE SOLICITUD DE MEMBRESÍA.");
    expect(d.subtitle).toBe("DECLARACIÓN JURADA Y COMPROMISO DE INDEMNIDAD.");
    expect(d.version).toBe(SA_VERSION);
    expect(d.closing).toBe("");
    expect(d.signature).toEqual({ label: "Firma del paciente", aclaracion: "Ana Prueba", dni: "30111222", codigo: "ABC123" });
  });
});

describe("saPlainText", () => {
  test("sin bloques vacíos y con el código de vinculación al final", () => {
    const t = saPlainText(build());
    expect(t).not.toMatch(/\n\n\n/);
    expect(t.split("\n\n").slice(-4)).toEqual([
      "Firma del paciente: [firmado]",
      "Aclaración: Ana Prueba",
      "DNI: 30111222",
      "Código de vinculación REPROCANN: ABC123",
    ]);
  });

  test("sin código de vinculación no agrega esa línea", () => {
    const t = saPlainText(build({ ...patient, codigo_vinculacion: undefined }));
    expect(t).not.toContain("Código de vinculación");
    expect(t.endsWith("DNI: 30111222")).toBe(true);
  });
});
