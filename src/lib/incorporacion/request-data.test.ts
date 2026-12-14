import { describe, expect, test } from "vitest";
import { buildRequestData, type RequestLeadRow } from "./request-data";

const lead: RequestLeadRow = {
  dni: "43861563", edad: 25, fecha_nacimiento: "2001-10-23", domicilio: "cabildo 430", localidad: "el jaguel", provincia: "Buenos Aires",
  codigo_vinculacion: "Mc7kAJS824702", medico_tratante: null, medico_matricula: null, diagnostico: "insomnio", dj_firmada_at: "2026-12-13T18:47:00Z",
  consentimiento_doc: null, contacts: { display_name: "Oscar Sebastian Veron", phone: "5491126739723", email: "v@x.com" },
};

describe("buildRequestData", () => {
  test("arma las filas en orden y formatea la fecha como DD/MM/AAAA", () => {
    const r = buildRequestData("L1", lead)!;
    expect(r.rows.map((x) => x.label).slice(0, 4)).toEqual(["Nombre y apellido", "DNI", "Fecha de nacimiento", "Edad"]);
    expect(r.rows.find((x) => x.label === "Fecha de nacimiento")?.value).toBe("23/10/2001");
    expect(r.rows.find((x) => x.label === "Edad")?.value).toBe("25 años");
    expect(r.djFirmada).toBe(true);
    expect(r.leadId).toBe("L1");
  });
  test("sin fecha o con formato raro: guion (null)", () => {
    expect(buildRequestData("L1", { ...lead, fecha_nacimiento: null })!.rows.find((x) => x.label === "Fecha de nacimiento")?.value).toBeNull();
  });
  test("el texto para copiar usa «—» en lo vacío", () => {
    expect(buildRequestData("L1", lead)!.texto).toContain("Médico tratante: —");
  });
  test("hasConsent sale de consentimiento_doc", () => {
    expect(buildRequestData("L1", { ...lead, consentimiento_doc: { path: "x" } })!.hasConsent).toBe(true);
    expect(buildRequestData("L1", lead)!.hasConsent).toBe(false);
  });
  test("solicitud sin datos ni consentimiento: null", () => {
    const vacio: RequestLeadRow = { ...lead, dni: null, edad: null, fecha_nacimiento: null, domicilio: null, localidad: null, provincia: null, codigo_vinculacion: null, diagnostico: null, dj_firmada_at: null, contacts: { display_name: "Ana", phone: null, email: null } };
    expect(buildRequestData("L1", vacio)).toBeNull();
  });
});
