import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { PDFDocument } from "pdf-lib";
import { buildOrderPdf } from "./order-pdf";
import { extractPdfText } from "@/lib/testing/pdf-text";
import { EMPTY_ORG } from "@/lib/org/settings";
import type { Branding } from "@/lib/brand/branding";

const brand = { displayName: "ONG Ñandú", palette: { night: "#0a1f14", primary: "#2f5d46", primaryDark: "#1d3f2e", accent: "#b6f23b", ink: "#111111", muted: "#666666", mist: "#f2f5f3", line: "#d9e0db", onNight: "#ffffff", onNightDim: "#c8d4cc" } } as unknown as Branding;

describe("buildOrderPdf", () => {
  it("arma una página con la orden", async () => {
    const bytes = await buildOrderPdf({
      number: 7, createdAt: "2026-12-15T15:00:00Z", tz: "America/Argentina/Buenos_Aires",
      patient: { name: "Thomás Nahuel Quiroga", dni: "46982196" },
      lines: [{ name: "Blue Dream", quantity: 2.5, unitPrice: 10000, subtotal: 25000 }],
      total: 25000, org: { ...EMPTY_ORG, legal_name: "Asociación", pago_alias: "mi.alias" }, brand, logo: null,
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});

describe("buildOrderPdf · marco legal REPROCANN", () => {
  const base = {
    number: 8, createdAt: "2026-12-15T15:00:00Z", tz: "America/Argentina/Buenos_Aires",
    lines: [{ name: "Blue Dream", quantity: 20, unitPrice: 0, subtotal: 0 }], total: 90000, plan: { nombre: "Plata", gramos: 20 },
    org: { ...EMPTY_ORG, legal_name: "Asociación", reprocann_registration: "123/45" }, brand, logo: null,
  };
  it("con los logos oficiales y el aviso nominal sigue siendo una página y pesa más que sin logos", async () => {
    const { loadLegalLogos } = await import("@/lib/legal/logos");
    const logos = await loadLegalLogos();
    expect(logos.reprocann).not.toBeNull();
    expect(logos.salud).not.toBeNull();
    const patient = { name: "Thomás Nahuel Quiroga", dni: "46982196" };
    const con = await buildOrderPdf({ ...base, patient, legalLogos: logos });
    const sin = await buildOrderPdf({ ...base, patient });
    expect((await PDFDocument.load(con)).getPageCount()).toBe(1);
    expect(con.length).toBeGreaterThan(sin.length);
  });
  it("titular sin DNI o logos que no se pueden leer: no rompe", async () => {
    const bytes = await buildOrderPdf({ ...base, patient: { name: "Ana", dni: "" }, legalLogos: { reprocann: new Uint8Array([1, 2, 3]), salud: null } });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});

describe("buildOrderPdf · aporte de membresía (no venta de genética)", () => {
  const input = {
    number: 9, createdAt: "2026-12-15T15:00:00Z", tz: "America/Argentina/Buenos_Aires",
    patient: { name: "Ana Pérez", dni: "30111222" },
    lines: [{ name: "Kritikal Bilbo", quantity: 20, unitPrice: 0, subtotal: 0 }], total: 90000, plan: { nombre: "Plata", gramos: 20 },
    org: { ...EMPTY_ORG, legal_name: "Asociación" }, brand, logo: null,
  };
  it("habla de membresía y aporte; no muestra la genética ni precio por gramo", async () => {
    const txt = await extractPdfText(await buildOrderPdf(input));
    expect(txt).toContain("APORTE DE MEMBRES");
    expect(txt).toContain("Membres");
    expect(txt).toContain("Plata");
    expect(txt).not.toMatch(/Kritikal|Bilbo/);
    expect(txt).not.toMatch(/PRECIO POR G|SUBTOTAL|TOTAL A PAGAR|GEN.TICA/);
  });
  it("pedido viejo sin plan: mismo documento, cobertura deducida de las líneas", async () => {
    const txt = await extractPdfText(await buildOrderPdf({ ...input, plan: null }));
    expect(txt).not.toMatch(/Kritikal|Bilbo|PRECIO POR G/);
    expect(txt).toContain("APORTE DE MEMBRES");
  });
});
