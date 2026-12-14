import { describe, expect, test } from "vitest";
import { DOC_SLOTS, docsFromDraft, encodeDocRef, documentosForLead, faltantes, draftKey, leadDocEntries } from "./documentos";

const F = "0b7e1c1e-8a53-4f0e-9a43-2f5f6a1d7c11";

describe("documentos del enlace de firma", () => {
  test("son cinco, en el orden en que se piden", () => {
    expect(DOC_SLOTS.map((s) => s.kind)).toEqual(["consentimiento", "dni_frente", "dni_dorso", "credencial_frente", "credencial_dorso"]);
  });
  test("se guardan en el borrador como «archivo|nombre» y se leen de vuelta", () => {
    const v = encodeDocRef({ file: `${F}.jpg`, name: "mi dni.jpg" });
    expect(docsFromDraft({ [draftKey("dni_frente")]: v })).toEqual({ dni_frente: { file: `${F}.jpg`, name: "mi dni.jpg" } });
  });
  test("un nombre con «|» no rompe la lectura", () => {
    const v = encodeDocRef({ file: `${F}.png`, name: "a|b.png" });
    expect(docsFromDraft({ doc_dni_dorso: v }).dni_dorso).toEqual({ file: `${F}.png`, name: "a|b.png" });
  });
  test("ignora archivos con forma inválida (nunca una ruta) y claves ajenas", () => {
    expect(docsFromDraft({ doc_dni_frente: "../../etc/passwd|x", doc_otro: `${F}.jpg|x`, nombre: "Ana" })).toEqual({});
  });
  test("faltantes: lo que todavía no subió, en orden", () => {
    const d = docsFromDraft({ doc_consentimiento: `${F}.pdf|c.pdf`, doc_dni_frente: `${F}.jpg|d.jpg` });
    expect(faltantes(d).map((s) => s.kind)).toEqual(["dni_dorso", "credencial_frente", "credencial_dorso"]);
  });
  test("para el lead: el consentimiento va aparte y el resto en `documentos`", () => {
    const d = docsFromDraft({ doc_consentimiento: `${F}.pdf|c.pdf`, doc_dni_frente: `${F}.jpg|d.jpg` });
    expect(documentosForLead(d)).toEqual({ consentimiento_doc: { file: `${F}.pdf`, name: "c.pdf" }, documentos: { dni_frente: { file: `${F}.jpg`, name: "d.jpg" } } });
    expect(documentosForLead({})).toEqual({ consentimiento_doc: null, documentos: null });
  });

  test("leadDocEntries: pasa al legajo cada documento con su tipo y carpeta, y descarta lo inválido", () => {
    const e = leadDocEntries({
      consentimiento_doc: { file: `${F}.pdf`, name: "c.pdf" },
      documentos: { dni_frente: { file: `${F}.jpg`, name: "d.jpg" }, dni_dorso: { file: "../x", name: "malo" }, credencial_dorso: { file: `${F}.png` } },
    });
    expect(e.map((x) => [x.legajoKind, x.dir, x.name])).toEqual([
      ["consent_reprocann", "consentimientos", "c.pdf"],
      ["dni_frente", "documentos", "d.jpg"],
      ["credencial_dorso", "documentos", "Credencial REPROCANN · dorso"],
    ]);
    expect(leadDocEntries(null)).toEqual([]);
  });
});
