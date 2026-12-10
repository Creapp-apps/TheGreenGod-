import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";

vi.mock("server-only", () => ({}));
import { describeDraft } from "./datos-tramite";
import { buildFichaSocioPdf } from "./ficha-pdf";

const draft = {
  nombre: "Gabriela Alejandra", apellido: "Galarza Puig", fecha_nacimiento: "1974-04-30", edad: "52", dni: "23902712",
  email: "gabitagaluig@gmail.com", telefono: "1167497341",
};
const input = (over: Record<string, unknown> = {}) => ({
  brandName: "The Green God", primary: "#2f5d46", logo: null, issuedOn: "10/12/2026", filas: describeDraft(draft, "instagram").filas, ...over,
});

describe("buildFichaSocioPdf", () => {
  it("arma un PDF válido titulado «Ficha de socio» con la ONG como autora", async () => {
    const bytes = await buildFichaSocioPdf(input());
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getTitle()).toBe("Ficha de socio");
    expect(pdf.getAuthor()).toBe("The Green God");
    expect(pdf.getPageCount()).toBe(1);
  });
  it("aguanta lo incompleto, un color inválido, caracteres fuera de WinAnsi y textos larguísimos", async () => {
    const largo = { ...draft, diagnostico: "dolor crónico ".repeat(60), email: "x".repeat(200) + "@mail.com", domicilio: "Ünïcode ✓ 漢字" };
    const bytes = await buildFichaSocioPdf(input({ primary: "no-es-un-color", filas: describeDraft(largo, "whatsapp").filas }));
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(1);
  });
  it("un logo que no es imagen no rompe la ficha", async () => {
    const bytes = await buildFichaSocioPdf(input({ logo: new Uint8Array([1, 2, 3]) }));
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
  });
});
