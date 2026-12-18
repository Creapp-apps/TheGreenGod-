import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { PDFDocument } from "pdf-lib";
import { buildLegajoPdf } from "./legajo-pdf";
import { jpegOrientation } from "./pdf-image";

// PNG de 1x1 píxel.
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));

function jpegWithOrientation(o: number): Uint8Array {
  // FFD8, APP1 con TIFF little-endian y una sola entrada: orientación.
  const tiff = [0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, o, 0, 0, 0, 0, 0, 0, 0];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = body.length + 2;
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, ...body, 0xff, 0xd9]);
}

describe("anexos del PDF del legajo", () => {
  it("lee la orientación EXIF de un JPG", () => {
    expect(jpegOrientation(jpegWithOrientation(6))).toBe(6);
    expect(jpegOrientation(jpegWithOrientation(3))).toBe(3);
    expect(jpegOrientation(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toBe(1);
    expect(jpegOrientation(PNG)).toBe(1);
  });

  it("agrega la foto en la carátula y los anexos: DNI, credencial y copia del consentimiento", async () => {
    const consent = await PDFDocument.create();
    consent.addPage([595, 842]);
    consent.addPage([595, 842]);
    const base = {
      brandName: "ONG Test", primary: "#2f5d46", logo: null, issuedOn: "01/01/2026",
      member: { first_name: "Ana", last_name: "Paz", dni: "123", birth_date: null, joined_at: "2026-01-01", address: null, province: null, phone: null, email: null },
      legajo: { numero: "0001" }, checklist: [],
    };
    const sin = await PDFDocument.load(await buildLegajoPdf(base));
    const con = await PDFDocument.load(
      await buildLegajoPdf({
        ...base,
        photo: { bytes: PNG },
        docs: [
          { kind: "dni_frente", label: "DNI (frente)", mime: "image/png", bytes: PNG },
          { kind: "dni_dorso", label: "DNI (dorso)", mime: "image/png", bytes: PNG },
          { kind: "credencial", label: "Credencial", mime: "image/png", bytes: PNG },
          { kind: "consent_reprocann", label: "Consentimiento", mime: "application/pdf", bytes: await consent.save() },
        ],
      }),
    );
    // DNI en 1 hoja + credencial en 1 hoja + 2 páginas del consentimiento.
    expect(con.getPageCount()).toBe(sin.getPageCount() + 4);
  });

  it("un anexo que no se puede leer no rompe el legajo", async () => {
    const out = await buildLegajoPdf({
      brandName: "ONG", primary: "#2f5d46", logo: null, issuedOn: "01/01/2026",
      member: { first_name: "Ana", last_name: "Paz", dni: "1", birth_date: null, joined_at: null, address: null, province: null, phone: null, email: null },
      legajo: {}, checklist: [], docs: [{ kind: "consent_reprocann", label: "C", mime: "application/pdf", bytes: Uint8Array.from([1, 2, 3]) }, { kind: "dni_frente", label: "D", mime: "image/webp", bytes: Uint8Array.from([1, 2, 3]) }],
    });
    expect((await PDFDocument.load(out)).getPageCount()).toBeGreaterThan(2);
  });

  it("la declaración jurada es obligatoria: se anexa si está y, si falta, el legajo lo dice", async () => {
    const dj = await PDFDocument.create();
    dj.addPage([595, 842]);
    const base = {
      brandName: "ONG", primary: "#2f5d46", logo: null, issuedOn: "01/01/2026",
      member: { first_name: "Ana", last_name: "Paz", dni: "1", birth_date: null, joined_at: null, address: null, province: null, phone: null, email: null },
      legajo: {}, checklist: [],
    };
    const sin = (await PDFDocument.load(await buildLegajoPdf(base))).getPageCount();
    const con = (await PDFDocument.load(await buildLegajoPdf({ ...base, docs: [{ kind: "dj", label: "DJ", mime: "application/pdf", bytes: await dj.save() }] }))).getPageCount();
    const falta = (await PDFDocument.load(await buildLegajoPdf({ ...base, djPendiente: true }))).getPageCount();
    expect(con).toBe(sin + 1);
    expect(falta).toBe(sin + 1);
  });

  it("la solicitud de membresía firmada se anexa a continuación de la declaración jurada", async () => {
    const mk = async (n: number) => { const d = await PDFDocument.create(); for (let k = 0; k < n; k++) d.addPage([595, 842]); return d.save(); };
    const base = {
      brandName: "ONG Test", primary: "#2f5d46", logo: null, issuedOn: "01/01/2026",
      member: { first_name: "Ana", last_name: "Paz", dni: "123", birth_date: null, joined_at: "2026-01-01", address: null, province: null, phone: null, email: null },
      legajo: { numero: "0001" }, checklist: [],
    };
    const sin = await PDFDocument.load(await buildLegajoPdf({ ...base, docs: [{ kind: "dj", label: "DJ", mime: "application/pdf", bytes: await mk(1) }] }));
    const con = await PDFDocument.load(await buildLegajoPdf({ ...base, docs: [{ kind: "dj", label: "DJ", mime: "application/pdf", bytes: await mk(1) }, { kind: "solicitud", label: "Solicitud", mime: "application/pdf", bytes: await mk(2) }] }));
    expect(con.getPageCount()).toBe(sin.getPageCount() + 2);
  });
});
