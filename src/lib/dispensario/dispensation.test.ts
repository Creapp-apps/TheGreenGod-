import { describe, expect, it } from "vitest";
import { dispensationSchema, formatQuantity, formatTicketNumber, formatTotals, sumByUnit } from "./dispensation";

const MEMBER = "11111111-1111-4111-8111-111111111111";

describe("formatos", () => {
  it("número de ticket y cantidades", () => {
    expect(formatTicketNumber(123)).toBe("000123");
    expect(formatQuantity(10, "g")).toBe("10 g");
    expect(formatQuantity(2.5, "g")).toBe("2,5 g");
    expect(formatQuantity(0.75, "ml")).toBe("0,75 ml");
  });
});

describe("dispensationSchema", () => {
  it("exige genética o producto", () => {
    expect(dispensationSchema.safeParse({ member_id: MEMBER, quantity: 5 }).success).toBe(false);
    expect(dispensationSchema.safeParse({ member_id: MEMBER, custom_name: "Aceite CBD 5%", quantity: "5,5" }).success).toBe(true);
  });
  it("cantidad positiva y acotada", () => {
    expect(dispensationSchema.safeParse({ member_id: MEMBER, custom_name: "X", quantity: 0 }).success).toBe(false);
    expect(dispensationSchema.safeParse({ member_id: MEMBER, custom_name: "X", quantity: 5000 }).success).toBe(false);
  });
});

describe("totales", () => {
  it("suma por unidad e ignora anuladas", () => {
    const t = sumByUnit([
      { quantity: 5, unit: "g", voided_at: null },
      { quantity: 2.5, unit: "g", voided_at: null },
      { quantity: 99, unit: "g", voided_at: "2026-01-01" },
      { quantity: 30, unit: "ml", voided_at: null },
    ]);
    expect(t).toEqual({ g: 7.5, ml: 30 });
    expect(formatTotals(t)).toBe("7,5 g · 30 ml");
    expect(formatTotals({})).toBe("0");
  });
});
