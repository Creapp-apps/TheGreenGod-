import { describe, expect, test } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildDeclaracionPdf, winAnsiSafe } from "./declaracion-pdf";
import { buildDeclaracionJurada, djPlainText } from "./declaracion-jurada";
import { EMPTY_ORG } from "@/lib/org/settings";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";

function texto(diagnostico = "dolor lumbar crónico") {
  const r = buildDeclaracionJurada(
    {
      nombre: "Ana", apellido: "Prueba", dni: "30111222", domicilio: "Calle Falsa 123", localidad: "Olivos",
      provincia: "Buenos Aires", medico_tratante: "Dr. Ejemplo", medico_matricula: "99999", diagnostico,
    },
    { ...EMPTY_ORG, legal_name: "Asociación de Prueba", cuit: "20-12345678-6" },
    new Date("2026-11-30T15:00:00Z"),
  );
  if (!r.ok) throw new Error("x");
  return djPlainText(r.doc);
}

const OPT = { updateMetadata: false };
describe("buildDeclaracionPdf", () => {
  test("genera un PDF válido con la firma incrustada", async () => {
    const bytes = await buildDeclaracionPdf({ texto: texto(), firma: PNG, firmadaAt: "2026-11-30T15:00:00Z", version: "v1", hash: "ab".repeat(32) });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(2000);
  });
  test("no falla con caracteres que la fuente no soporta (emoji, etc.)", async () => {
    const bytes = await buildDeclaracionPdf({ texto: texto("dolor 😀 crónico ✓"), firma: PNG, firmadaAt: null, version: null, hash: null });
    expect(bytes.length).toBeGreaterThan(2000);
  });
});

describe("winAnsiSafe", () => {
  test("conserva acentos y reemplaza lo no soportado", () => {
    expect(winAnsiSafe("N° 5 – señor ñandú “ok”")).toBe("N° 5 – señor ñandú “ok”");
    expect(winAnsiSafe("hola 😀")).toBe("hola ??");
  });

  test("productor MiONG y autor = nombre saneado de la ONG", async () => {
    const bytes = await buildDeclaracionPdf({ texto: texto(), firma: PNG, firmadaAt: null, version: null, hash: null, orgName: "ONG B\r\n\u202Ex" });
    const d = await PDFDocument.load(bytes, OPT);
    expect(d.getProducer()).toBe("MiONG");
    expect(d.getAuthor()).toBe("ONG B x");
    const sin = await PDFDocument.load(await buildDeclaracionPdf({ texto: texto(), firma: PNG, firmadaAt: null, version: null, hash: null }), OPT);
    expect(sin.getAuthor()).toBe("MiONG");
  });
});
