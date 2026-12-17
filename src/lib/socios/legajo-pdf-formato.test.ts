import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { writeFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { buildLegajoPdf } from "./legajo-pdf";
import { legajoChecklist } from "./legajo";

const base = {
  brandName: "ONG Test", primary: "#2f5d46", logo: null, issuedOn: "01/01/2026",
  member: { first_name: "Juan Ignacio", last_name: "Delfanti", dni: "29482674", birth_date: "1982-07-28", joined_at: "2026-01-01", address: "Guemes 536", province: "Buenos Aires", phone: "1111", email: "a@b.c" },
  checklist: [] as { label: string; done: boolean }[],
};
const largo = "paciente de 44 años de edad, con antecedentes de glaucoma en la niñez, tratado con gotas cannabicas en un ciclo de 9 meses, con resultados favorables. En la actualidad cursa con episodios de cefalea intensa, 7/10, que dificulta la conciliacion del sueño. ";

describe("formato del PDF del legajo", () => {
  it("genera el PDF con filas largas y rótulo largo sin romperse", async () => {
    const bytes = await buildLegajoPdf({ ...base, legajo: { numero: "0001", resumen: largo, diagnostico: largo, sintomas: largo, tratamiento: largo, justificacion: largo, producto: "aceite", cultivo_domicilio: "Plutarco 5588" }, cultivoOng: "Plutarco 5588, Moreno" });
    if (process.env.PDF_OUT) writeFileSync(process.env.PDF_OUT, bytes);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
  });
});

describe("control del legajo: consentimiento Ley 25.326", () => {
  const f = (kind: string) => ({ kind });
  const ley = (files: { kind: string }[], opts?: { djFirmada: boolean }) => legajoChecklist(files as never, opts).find((d) => d.kind === "consent_ley25326")?.done;
  it("con DJ firmada o consentimiento REPROCANN se da por prestado", () => {
    expect(ley([], { djFirmada: true })).toBe(true);
    expect(ley([f("consent_reprocann")], { djFirmada: false })).toBe(true);
  });
  it("sin nada de eso sigue faltando; el listado del panel (sin opts) no cambia", () => {
    expect(ley([], { djFirmada: false })).toBe(false);
    expect(ley([f("consent_reprocann")])).toBe(false);
    expect(ley([f("consent_ley25326")])).toBe(true);
  });
});
