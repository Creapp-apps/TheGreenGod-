import { describe, expect, it } from "vitest";
import { cleanProofName, parsePaymentProof, pdfHasActiveContent, sniffProof } from "./payment-proof";

describe("parsePaymentProof", () => {
  const ok = "123e4567-e89b-12d3-a456-426614174000.pdf";
  it("acepta el nombre generado por el servidor", () => {
    expect(parsePaymentProof({ file: ok, name: "x.pdf" })).toEqual({ file: ok, name: "x.pdf" });
  });
  it("rechaza rutas y nombres ajenos", () => {
    expect(parsePaymentProof({ file: `otra-ong/payment-proofs/${ok}`, name: "x" })).toBeNull();
    expect(parsePaymentProof({ file: "../x.pdf", name: "x" })).toBeNull();
    expect(parsePaymentProof("x")).toBeNull();
  });
});

const bytes = (...v: number[]) => new Uint8Array([...v, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
describe("sniffProof", () => {
  it("reconoce el tipo real por los bytes", () => {
    expect(sniffProof(bytes(0x25, 0x50, 0x44, 0x46, 0x2d))?.ext).toBe("pdf");
    expect(sniffProof(bytes(0xff, 0xd8, 0xff))?.ext).toBe("jpg");
    expect(sniffProof(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))?.ext).toBe("png");
    expect(sniffProof(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))?.ext).toBe("webp");
  });
  it("rechaza ejecutables, HTML y SVG aunque declaren otro tipo", () => {
    expect(sniffProof(new TextEncoder().encode("<html><script>alert(1)</script>"))).toBeNull();
    expect(sniffProof(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBeNull();
    expect(sniffProof(bytes(0x4d, 0x5a))).toBeNull();
  });
});
describe("pdfHasActiveContent / cleanProofName", () => {
  it("detecta scripts en un PDF", () => {
    expect(pdfHasActiveContent(new TextEncoder().encode("%PDF-1.4 << /OpenAction << /S /JavaScript >> >>"))).toBe(true);
    expect(pdfHasActiveContent(new TextEncoder().encode("%PDF-1.4 << /Type /Page >>"))).toBe(false);
  });
  it("limpia el nombre", () => {
    expect(cleanProofName("..\\..\\a/<b>comp\u0000robante.pdf")).toBe("bcomprobante.pdf");
  });
});
