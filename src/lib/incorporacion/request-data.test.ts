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

describe("documentos subidos en el enlace de firma", () => {
  const F = "0b7e1c1e-8a53-4f0e-9a43-2f5f6a1d7c11";
  const base = { dni: "30111222", edad: 30, fecha_nacimiento: null, domicilio: null, localidad: null, provincia: null, codigo_vinculacion: null, medico_tratante: null, medico_matricula: null, diagnostico: null, dj_firmada_at: null, consentimiento_doc: null, contacts: { display_name: "Ana", phone: null, email: null } };
  test("lista los cinco: los subidos con ok y el resto como faltantes", () => {
    const r = buildRequestData("L1", { ...base, consentimiento_doc: { file: `${F}.pdf`, name: "c.pdf" }, documentos: { dni_frente: { file: `${F}.jpg`, name: "d.jpg" } } })!;
    expect(r.docs.map((d) => [d.kind, d.ok])).toEqual([["consentimiento", true], ["dni_frente", true], ["dni_dorso", false], ["credencial_frente", false], ["credencial_dorso", false]]);
  });
  test("sin la columna `documentos` (migración sin aplicar) todo sigue andando", () => {
    expect(buildRequestData("L1", base)!.docs.every((d) => !d.ok)).toBe(true);
  });
});

describe("solicitud de asociación a la ONG en la lista de documentos", () => {
  test("sin dato de firma (tabla sin migrar) no figura", () => {
    expect(buildRequestData("L1", lead)!.docs.some((d) => d.kind === "solicitud_alta")).toBe(false);
  });
  test("figura como último documento, pendiente o firmada, y cuenta en la lista", () => {
    const pend = buildRequestData("L1", lead, { solicitudFirmada: false })!;
    expect(pend.docs.at(-1)).toEqual({ kind: "solicitud_alta", label: "Solicitud de asociación a la ONG", ok: false });
    expect(pend.solicitudFirmada).toBe(false);
    const ok = buildRequestData("L1", lead, { solicitudFirmada: true })!;
    expect(ok.docs.at(-1)).toMatchObject({ kind: "solicitud_alta", ok: true });
  });
});
