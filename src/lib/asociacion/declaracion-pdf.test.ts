import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { PDFDocument } from "pdf-lib";
import { buildDeclaracionPdf, FirmaInvalidaError, splitTexto, winAnsiSafe } from "./declaracion-pdf";
import { buildSolicitudAlta, saPlainText } from "./solicitud-alta";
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

describe("firma con dimensiones fuera de tope", () => {
  // PNG mínimo con IHDR 30000x30000: pocos bytes, pero pdf-lib intentaría decodificar 900 M de píxeles.
  const hugePng = (w: number, h: number) => {
    const b = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]).copy(b);
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    return `data:image/png;base64,${b.toString("base64")}`;
  };
  const base = { firmadaAt: null, version: null, hash: null };

  test("rechaza un PNG de 30000x30000 sin decodificarlo", async () => {
    await expect(buildDeclaracionPdf({ ...base, texto: texto(), firma: hugePng(30000, 30000) })).rejects.toBeInstanceOf(FirmaInvalidaError);
  });
  test("rechaza una firma que no es un PNG con cabecera válida", async () => {
    await expect(buildDeclaracionPdf({ ...base, texto: texto(), firma: "data:image/png;base64,AAAA" })).rejects.toThrow(/firma/i);
  });
});

function textoSolicitud(codigo: string | undefined = "ABC123") {
  const r = buildSolicitudAlta(
    { nombre: "Ana", apellido: "Prueba", dni: "30111222", domicilio: "x", localidad: "y", provincia: "Buenos Aires", medico_tratante: "", medico_matricula: "", diagnostico: "", codigo_vinculacion: codigo },
    { ...EMPTY_ORG, legal_name: "Asociación de Prueba", cuit: "20-12345678-6" },
    new Date("2026-11-30T15:00:00Z"),
  );
  if (!r.ok) throw new Error("x");
  return saPlainText(r.doc);
}

describe("splitTexto (bloque de firma genérico)", () => {
  test("la declaración jurada conserva sus dos filas: Aclaración y DNI", () => {
    const t = splitTexto(texto());
    expect(t.rows).toEqual([["Aclaración:", "Ana Prueba"], ["DNI:", "30111222"]]);
    expect(t.body.at(-1)).toMatch(/^En prueba de conformidad/);
  });
  test("la solicitud suma el código de vinculación y no deja el cierre vacío", () => {
    const t = splitTexto(textoSolicitud());
    expect(t.rows).toEqual([["Aclaración:", "Ana Prueba"], ["DNI:", "30111222"], ["Código de vinculación REPROCANN:", "ABC123"]]);
    expect(t.body).toHaveLength(7);
    expect(t.head).toBe("NOTA DE SOLICITUD DE MEMBRESÍA. DECLARACIÓN JURADA Y COMPROMISO DE INDEMNIDAD.");
  });
});

describe("buildDeclaracionPdf con la solicitud", () => {
  test("usa el título del documento y se arma con las tres filas de firma", async () => {
    const bytes = await buildDeclaracionPdf({ texto: textoSolicitud(), firma: PNG, firmadaAt: "2026-12-18T15:00:00Z", version: "2026-12-18", hash: "ab".repeat(32), pdfTitle: "Solicitud de membresía" });
    const d = await PDFDocument.load(bytes, OPT);
    expect(d.getTitle()).toBe("Solicitud de membresía");
  });
  test("sin pdfTitle el de la declaración jurada no cambia", async () => {
    const d = await PDFDocument.load(await buildDeclaracionPdf({ texto: texto(), firma: PNG, firmadaAt: null, version: null, hash: null }), OPT);
    expect(d.getTitle()).toBe("Declaración jurada del paciente");
  });
});
