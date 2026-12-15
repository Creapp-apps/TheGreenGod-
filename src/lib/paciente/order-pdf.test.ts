import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { PDFDocument } from "pdf-lib";
import { buildOrderPdf } from "./order-pdf";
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
