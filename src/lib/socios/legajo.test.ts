import { describe, expect, test, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { addYears, composeAddress, fullName, hasLegajoData, legajoChecklist, legajoSections, parseLegajo, LEGAJO_DOCS } from "./legajo";
import { clinicalBlock } from "./legajo-sync";
import { pickMemberInput } from "./contacts";
import { buildLegajoPdf, legajoFileBase } from "./legajo-pdf";

vi.mock("server-only", () => ({}));

describe("parseLegajo", () => {
  test("solo claves conocidas, texto limpio y fechas/horas válidas", () => {
    const l = parseLegajo({ numero: " 12 ", emision: "2025-03-01", vencimiento: "01/03/2028", consent_prof_hora: "9:5", modalidad: "otra", sexo: "F", tenant_id: "x", resumen: "" });
    expect(l).toEqual({ numero: "12", emision: "2025-03-01", sexo: "F" });
  });
  test("forma inválida = vacío", () => {
    expect(parseLegajo(null)).toEqual({});
    expect(parseLegajo([1])).toEqual({});
    expect(hasLegajoData(parseLegajo("x"))).toBe(false);
  });
});

describe("fechas y domicilio", () => {
  test("addYears respeta el 29/02", () => {
    expect(addYears("2025-03-01", 3)).toBe("2028-03-01");
    expect(addYears("2024-02-29", 3)).toBe("2027-02-28");
    expect(addYears("nope", 3)).toBeNull();
  });
  test("composeAddress desglosado, o null sin calle", () => {
    expect(composeAddress({ calle: "Mitre", altura: "123", piso: "4", depto: "B", localidad: "Rosario" })).toBe("Mitre 123, Piso 4, Dpto B, Rosario");
    expect(composeAddress({ localidad: "Rosario" })).toBeNull();
  });
});

describe("pickMemberInput con legajo", () => {
  test("normaliza legajo, arma address y no manda joined_at vacío", () => {
    const out = pickMemberInput({ first_name: "A", last_name: "B", dni: "1", joined_at: null, legajo: { calle: "Mitre", altura: "1", x: "y" }, tenant_id: "t" } as never) as Record<string, unknown>;
    expect(out.joined_at).toBeUndefined();
    expect(out.tenant_id).toBeUndefined();
    expect(out.legajo).toEqual({ calle: "Mitre", altura: "1" });
    expect(out.address).toBe("Mitre 1");
  });
});

describe("checklist y secciones", () => {
  test("agregado / falta según el tipo de archivo", () => {
    const c = legajoChecklist([{ kind: "dni_frente" }, { kind: undefined }]);
    expect(c).toHaveLength(LEGAJO_DOCS.length);
    expect(c.filter((x) => x.done).map((x) => x.kind)).toEqual(["dni_frente"]);
  });
  test("lo que falta sale null y el cultivo por defecto es el mismo domicilio", () => {
    const m = { first_name: "Ana", last_name: "Paz", dni: "1", birth_date: "1990-05-02", joined_at: "2026-01-10", address: null, province: null, phone: null, email: null };
    const s = legajoSections(m, { tramite: "99", emision: "2025-03-01" });
    const rep = s.find((x) => x.titulo === "Autorización REPROCANN")!;
    expect(rep.filas.find((f) => f.label === "N° de trámite")?.value).toBe("99");
    expect(rep.filas.find((f) => f.label === "Emisión")?.value).toBe("01/03/2025");
    expect(rep.filas.find((f) => f.label === "Vencimiento")?.value).toBeNull();
    expect(s.find((x) => x.titulo === "Domicilio")!.filas.find((f) => f.label === "Lugar de cultivo")?.value).toBe("Mismo que el domicilio");
  });
});

describe("clinicalBlock", () => {
  test("arma el bloque o null", () => {
    expect(clinicalBlock({})).toBeNull();
    expect(clinicalBlock({ sintomas: "dolor", producto: "CBD 20:1" })).toBe("[Legajo]\nSíntomas: dolor\nProducto indicado: CBD 20:1\n[/Legajo]");
  });
});

describe("PDF del legajo", () => {
  test("genera carátula + contenido y el nombre de archivo es seguro", async () => {
    const bytes = await buildLegajoPdf({
      brandName: "ONG Test", primary: "#2f5d46", logo: null, issuedOn: "01/01/2026",
      member: { first_name: "Ana", last_name: "Paz", dni: "123", birth_date: null, joined_at: "2026-01-01", address: null, province: null, phone: null, email: null },
      legajo: { numero: "7", tramite: "55", medico: "Dra. X", resumen: "texto ".repeat(300) },
      checklist: [{ label: "DNI (frente)", done: true }, { label: "DNI (dorso)", done: false }],
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(legajoFileBase("Ana/", "Paz:")).toBe("Ana Paz - Legajo de Paciente");
  });
});

describe("fullName", () => {
  test("nombres primero y apellido al final, como el DNI, sin coma", () => {
    expect(fullName({ first_name: "Thomás Nahuel", last_name: "Quiroga" })).toBe("Thomás Nahuel Quiroga");
    expect(fullName({ first_name: "THOMÁS", last_name: "quiroga" })).toBe("Thomás Quiroga");
    expect(fullName({ first_name: "Ana", last_name: "McDonald" })).toBe("Ana McDonald");
  });
});

describe("legajoChecklist · solicitud de membresía", () => {
  test("sin la opción no agrega renglón; con ella figura firmada o faltante", () => {
    expect(legajoChecklist([]).some((c) => c.kind === "solicitud")).toBe(false);
    expect(legajoChecklist([], { djFirmada: true, solicitudFirmada: true }).find((c) => c.kind === "solicitud")).toMatchObject({ label: "Solicitud de membresía firmada", done: true });
    expect(legajoChecklist([], { djFirmada: true, solicitudFirmada: false }).find((c) => c.kind === "solicitud")?.done).toBe(false);
  });
});
