import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { buildDonationReceiptPdf, formatReceiptNumber } from "./donation-receipt";

describe("recibo de donación", () => {
  test("el número se muestra con ceros a la izquierda", () => {
    expect(formatReceiptNumber(7)).toBe("R-000007");
  });
  test("genera un PDF válido aunque haya tildes, ñ y caracteres raros", async () => {
    const bytes = await buildDonationReceiptPdf({
      receiptNumber: 12,
      date: "2026-12-15",
      donorName: "María Ñandú «Peña» 🌿",
      donorDniCuit: "27-12345678-9",
      amount: 50000,
      campaign: "Obra de la sede",
      org: { name: "The Green God", cuit: "30-12345678-9", address: "Av. Siempreviva 742, Neuquén" },
    });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(1000);
  });
});
