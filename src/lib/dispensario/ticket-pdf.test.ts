import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { EMPTY_ORG, type OrgSettings } from "@/lib/org/settings";
import { PDFDocument } from "pdf-lib";
import { BASE_PALETTE } from "@/lib/brand/defaults";
import type { Branding } from "@/lib/brand/branding";
import { extractPdfText } from "@/lib/testing/pdf-text";
import { buildTicketPdf } from "./ticket-pdf";
import type { Dispensation } from "./dispensation";

const base: Dispensation = {
  id: "d1", ticket_number: 42, member_id: "m1", member_name: "Ana Pérez", member_dni: "30111222",
  strain_id: null, strain_name: "Blue Dream", product: "Flor", quantity: 5.5, unit: "g", notes: "Entrega mensual.",
  dispensed_at: "2026-11-30T15:00:00Z", dispensed_by: null, voided_at: null, void_reason: null,
};
const mk = (name: string, night: string): Branding => ({
  tenantId: "t", displayName: name, tagline: null, palette: { ...BASE_PALETTE, night }, logoMarkUrl: null, logoWordmarkUrl: null, faviconUrl: null, ogImageUrl: null,
});
const A = mk("ONG A", "#112233");
const B = mk("ONG B", "#445566");
const tz = "America/Argentina/Buenos_Aires";
const org = { ...EMPTY_ORG, legal_name: "Asociación The Green God", cuit: "20-12345678-6" };

const OPT = { updateMetadata: false };
describe("buildTicketPdf", () => {
  it("genera un PDF válido", async () => {
    const bytes = await buildTicketPdf({ dispensation: base, org, tz, monthTotal: { g: 12 }, brand: A, logo: null });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(2000);
  });
  it("soporta anulados y caracteres fuera de WinAnsi", async () => {
    const bytes = await buildTicketPdf({
      dispensation: { ...base, strain_name: "Genética “Ñandú” ✓", voided_at: "2026-12-01T10:00:00Z", void_reason: "Error de carga" },
      org, tz, monthTotal: {}, brand: A, logo: null,
    });
    expect(bytes.length).toBeGreaterThan(2000);
  });

  const render = (brand: Branding, logo: Uint8Array | null = null, o: OrgSettings = org) =>
    buildTicketPdf({ dispensation: base, org: o, tz, monthTotal: {}, brand, logo });
  // PNG 1x1 válido
  const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));

  it("PDF de dos ONG sin mezcla", async () => {
    const a = await render(A, null, { ...EMPTY_ORG, legal_name: "Razon A" });
    const b = await render(B, null, { ...EMPTY_ORG, legal_name: "Razon B" });
    const ta = await extractPdfText(a);
    const tb = await extractPdfText(b);
    expect(ta).toContain("ONG A");
    expect(ta).not.toContain("ONG B");
    expect(tb).toContain("ONG B");
    expect(tb).not.toContain("ONG A");
    expect(ta + tb).not.toMatch(/green[\s_-]?god/i);
    expect((await PDFDocument.load(a, OPT)).getTitle()).toContain("ONG A");
    expect((await PDFDocument.load(a, OPT)).getProducer()).toBe("MiONG");
    expect((await PDFDocument.load(b, OPT)).getAuthor()).toBe("ONG B");
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });
  it("la paleta de la ONG cambia el documento (mismo nombre, otro color)", async () => {
    const x = await render(mk("ONG A", "#112233"));
    const y = await render(mk("ONG A", "#445566"));
    expect(Buffer.from(x).equals(Buffer.from(y))).toBe(false);
  });
  it("con logo PNG lo incrusta; sin logo o con bytes inválidos/WebP sale igual sin imagen", async () => {
    const withLogo = await render(A, PNG);
    expect(Buffer.from(withLogo).toString("latin1")).toContain("/Subtype /Image");
    for (const bad of [null, new Uint8Array([1, 2, 3]), Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]), PNG.slice(0, 20)]) {
      const pdf = await render(A, bad);
      expect(Buffer.from(pdf).toString("latin1")).not.toContain("/Subtype /Image");
      expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe("%PDF-");
    }
  });
  it("nombre con saltos de línea o bidi: saneado en título, autor y texto", async () => {
    const pdf = await render(mk("ONG\r\nX\u202Eevil", "#112233"));
    const d = await PDFDocument.load(pdf, OPT);
    expect(d.getAuthor()).toBe("ONG X evil");
    expect(d.getTitle()).not.toMatch(/[\r\n\u202E]/);
    expect(await extractPdfText(pdf)).not.toMatch(/\u202E/);
  });

  it("nombre de 80 caracteres: una sola línea, sin enrollarse sobre el rótulo", async () => {
    const pdf = await render(mk("Asociación Civil Cultivadores Solidarios del Litoral Argentino Norte Grande 1234", "#112233"));
    const txt = await extractPdfText(pdf);
    // el nombre se dibuja con un único Tj (drawText sin maxWidth no parte líneas)
    expect(txt).toContain("Asociaci");
    expect(txt).toContain("CLUB SOCIAL DE CULTIVO");
  });

  it("dispensa de membresía: sin genética en el documento, con el plan y el aviso legal", async () => {
    const txt = await extractPdfText(await buildTicketPdf({ dispensation: base, org, tz, monthTotal: {}, brand: A, logo: null, membershipName: "Plata" }));
    expect(txt).not.toContain("Blue Dream");
    expect(txt).toContain("Membres");
    expect(txt).toContain("Plata");
    expect(txt).toContain("EXCLUSIVAMENTE");
  });
  it("sin plan conocido: igual sale como membresía, sin genética", async () => {
    const txt = await extractPdfText(await buildTicketPdf({ dispensation: base, org, tz, monthTotal: {}, brand: A, logo: null }));
    expect(txt).not.toContain("Blue Dream");
    expect(txt).toContain("Membres");
  });
});
