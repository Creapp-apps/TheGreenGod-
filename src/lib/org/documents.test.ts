import { describe, expect, it } from "vitest";
import { DOC_LIMITS, ORG_DOCS, formatBytes, missingDocs, safeFileName } from "./documents";

describe("lista de documentos", () => {
  it("las claves son únicas y con formato simple", () => {
    expect(new Set(ORG_DOCS.map((d) => d.key)).size).toBe(ORG_DOCS.length);
    for (const d of ORG_DOCS) expect(d.key).toMatch(/^[a-z_]+$/);
  });
  it("todos tienen título y descripción", () => {
    for (const d of ORG_DOCS) {
      expect(d.title.length).toBeGreaterThan(3);
      expect(d.description.length).toBeGreaterThan(10);
    }
  });
});

describe("missingDocs", () => {
  it("sin nada cargado faltan todos", () => expect(missingDocs([])).toHaveLength(ORG_DOCS.length));
  it("descuenta los cargados (aunque haya varios archivos de uno)", () => {
    expect(missingDocs(["estatuto", "estatuto", "cuit"])).toHaveLength(ORG_DOCS.length - 2);
  });
  it("con todos cargados no falta ninguno", () => expect(missingDocs(ORG_DOCS.map((d) => d.key))).toEqual([]));
  it("ignora claves que ya no están en la lista", () => expect(missingDocs(["viejo"])).toHaveLength(ORG_DOCS.length));
});

describe("utilidades", () => {
  it("formatBytes", () => {
    expect(formatBytes(900)).toBe("900 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(1.5 * 1024 * 1024)).toBe("1,5 MB");
  });
  it("safeFileName saca rutas y controles", () => {
    expect(safeFileName("C:\\x\\estatuto.pdf")).toBe("estatuto.pdf");
    expect(safeFileName("../../a/b.pdf")).toBe("b.pdf");
    expect(safeFileName("")).toBe("documento");
    expect(safeFileName("a".repeat(300)).length).toBe(120);
  });
  it("límites", () => {
    expect(DOC_LIMITS.types["application/pdf"]).toBe("pdf");
    expect(DOC_LIMITS.maxBytes).toBe(10 * 1024 * 1024);
  });
});
