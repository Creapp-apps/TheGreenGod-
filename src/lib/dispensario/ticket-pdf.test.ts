import { describe, expect, it } from "vitest";
import { EMPTY_ORG } from "@/lib/org/settings";
import { buildTicketPdf } from "./ticket-pdf";
import type { Dispensation } from "./dispensation";

const base: Dispensation = {
  id: "d1", ticket_number: 42, member_id: "m1", member_name: "Ana Pérez", member_dni: "30111222",
  strain_id: null, strain_name: "Blue Dream", product: "Flor", quantity: 5.5, unit: "g", notes: "Entrega mensual.",
  dispensed_at: "2026-11-30T15:00:00Z", dispensed_by: null, voided_at: null, void_reason: null,
};
const org = { ...EMPTY_ORG, legal_name: "Asociación The Green God", cuit: "20-12345678-6" };

describe("buildTicketPdf", () => {
  it("genera un PDF válido", async () => {
    const bytes = await buildTicketPdf({ dispensation: base, org, tz: "America/Argentina/Buenos_Aires", monthTotal: { g: 12 } });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(2000);
  });
  it("soporta anulados y caracteres fuera de WinAnsi", async () => {
    const bytes = await buildTicketPdf({
      dispensation: { ...base, strain_name: "Genética “Ñandú” ✓", voided_at: "2026-12-01T10:00:00Z", void_reason: "Error de carga" },
      org, tz: "America/Argentina/Buenos_Aires", monthTotal: {},
    });
    expect(bytes.length).toBeGreaterThan(2000);
  });
});
