import { describe, expect, test } from "vitest";
import { buildDeclaracionJurada, dateParts, djPlainText, type DjPatient } from "./declaracion-jurada";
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
};
const org: OrgSettings = { ...EMPTY_ORG, legal_name: "Asociación de Prueba", cuit: "20-12345678-6" };
const signedAt = new Date("2026-11-30T15:00:00Z");

function build(o: OrgSettings = org) {
  const r = buildDeclaracionJurada(patient, o, signedAt);
  if (!r.ok) throw new Error("debía armarse");
  return r.doc;
}

describe("buildDeclaracionJurada", () => {
  test("falla si faltan razón social o CUIT en Ajustes", () => {
    expect(buildDeclaracionJurada(patient, EMPTY_ORG, signedAt)).toEqual({ ok: false, error: "org_incompleta" });
    expect(buildDeclaracionJurada(patient, { ...org, cuit: null }, signedAt).ok).toBe(false);
  });

  test("vuelca los datos del paciente y de la ONG", () => {
    const text = build().paragraphs.join("\n");
    expect(text).toContain("Ana Prueba, DNI N° 30111222");
    expect(text).toContain("Calle Falsa 123, Olivos, Buenos Aires");
    expect(text).toContain("Dr. Ejemplo, Matrícula Profesional N° 99999");
    expect(text).toContain("acredita la existencia de dolor lumbar crónico");
    expect(text).toContain("“Asociación de Prueba”, CUIT N° 20-12345678-6");
  });

  test("sin médico cargado (lo asigna el equipo): remite al legajo, sin espacios en blanco, y la versión lo distingue", () => {
    const r = buildDeclaracionJurada({ ...patient, medico_tratante: "", medico_matricula: "" }, org, signedAt);
    if (!r.ok) throw new Error("debía armarse");
    const text = r.doc.paragraphs.join("\n");
    expect(text).toContain("supervisado por un/a profesional médico/a, cuyo nombre y Matrícula Profesional serán consignados por la ONG “Asociación de Prueba” en mi legajo, quien ha prescripto");
    expect(text).not.toContain("Matrícula Profesional N°");
    expect(r.doc.version).toBe("2026-12-01-medico-a-designar");
    expect(build().version).toBe("2026-12-01");
  });

  test("la ONG figura inscripta y no 'en proceso de inscripción'", () => {
    const text = build().paragraphs.join("\n");
    expect(text).toContain("se encuentra inscripta ante el Registro del Programa de Cannabis (REPROCANN)");
    expect(text).not.toMatch(/en proceso de inscripci/i);
  });

  test("no incluye el párrafo de 'falta de respuesta' (redundante)", () => {
    expect(build().paragraphs.join("\n")).not.toMatch(/falta de respuesta/i);
    expect(build().paragraphs).toHaveLength(7);
  });

  test("djPlainText incluye título, cierre y datos de firma", () => {
    const t = djPlainText(build());
    expect(t).toContain("DECLARACIÓN JURADA PACIENTE.");
    expect(t).toContain("a los 30 días del mes de noviembre");
    expect(t).toContain("Aclaración: Ana Prueba");
  });

  test("incluye el N° de inscripción solo si está cargado", () => {
    expect(build().paragraphs.join("\n")).not.toContain("inscripción N°");
    const withReg = build({ ...org, reprocann_registration: "123/2026" }).paragraphs.join("\n");
    expect(withReg).toContain("(inscripción N° 123/2026)");
  });

  test("cierre con la capital de la provincia del paciente y fecha en letras (hora de Buenos Aires)", () => {
    expect(build().closing).toBe(
      "En prueba de conformidad, firmo la presente declaración jurada en la ciudad de Buenos Aires, a los 30 días del mes de noviembre del año 2026.",
    );
  });

  test("bloque de firma con aclaración y DNI", () => {
    expect(build().signature).toEqual({ label: "Firma del paciente", aclaracion: "Ana Prueba", dni: "30111222" });
  });
});

describe("dateParts", () => {
  test("usa la zona horaria de Buenos Aires (no UTC)", () => {
    // 01:30 UTC del 1/12 sigue siendo 30/11 22:30 en Argentina.
    expect(dateParts(new Date("2026-12-01T01:30:00Z"))).toEqual({ day: 30, month: "noviembre", year: 2026 });
  });
});
