import { describe, expect, test } from "vitest";
import type { LedgerRow } from "./metrics";
import { buildSubdiario, subdiarioCsv } from "./subdiario";

const row = (o: Partial<LedgerRow>): LedgerRow => ({
  id: "x", occurredOn: "2026-12-10", kind: "ingreso", amount: 100, accountId: "a1", accountName: "BBVA", categoryName: "Pedidos (dispensa)",
  accountingCode: "4.1.03", accountingName: "Dispensa (pedidos)", origin: "pedido", memberId: "m1", memberName: "Juan Delfanti", description: "Pedido P-000005 — Juan Delfanti",
  channel: "digital", deliveryMode: "envio", paymentMethod: "transferencia", province: null, locality: null, sourceId: "o1", ...o,
});
const range = { from: "2026-12-01", to: "2026-12-31" };

describe("buildSubdiario", () => {
  test("incluye cuotas, canon, pedidos y donaciones; excluye egresos, ajustes y transferencias", () => {
    const rows = [
      row({ id: "1" }),
      row({ id: "2", origin: "cuota", categoryName: "Cuotas de socios", accountingCode: "4.1.01", accountingName: "Cuotas de socios", description: "Cuota 2026-12" }),
      row({ id: "3", origin: "canon", categoryName: "Alta de socio", accountingCode: "4.1.02", accountingName: "Canon de ingreso" }),
      row({ id: "4", origin: "donacion", categoryName: "Donaciones", accountingCode: "4.1.04", accountingName: "Donaciones", memberId: null, memberName: null }),
      row({ id: "5", kind: "egreso", origin: "compra" }),
      row({ id: "6", origin: "manual", categoryName: "Ajuste (+)", accountingCode: "9.02", accountingName: "Ajustes" }),
      row({ id: "7", origin: "transferencia" }),
    ];
    const s = buildSubdiario(rows, range);
    expect(s.rows.map((r) => r.id)).toEqual(["1", "2", "3", "4"]);
    expect(s.totals.total).toBe(400);
  });
  test("una devolución resta del total y de la imputación del cobro original", () => {
    const rows = [row({ id: "mov-1", amount: 1000 }), row({ id: "rev", kind: "egreso", origin: "reversa", amount: 1000, sourceId: "mov-1", categoryName: "Devoluciones", accountingCode: null, accountingName: null, description: "Devolución — Pedido P-000005" })];
    const s = buildSubdiario(rows, range);
    expect(s.totals.total).toBe(0);
    expect(s.totals.porImputacion["4.1.03 Dispensa (pedidos)"]).toBe(0);
    expect(s.rows.find((r) => r.id === "rev")!.total).toBe(-1000);
  });
  test("ordena por fecha y respeta el rango", () => {
    const s = buildSubdiario([row({ id: "b", occurredOn: "2026-12-20" }), row({ id: "a", occurredOn: "2026-12-02" }), row({ id: "z", occurredOn: "2027-01-01" })], range);
    expect(s.rows.map((r) => r.id)).toEqual(["a", "b"]);
  });
  test("sin movimientos: total cero", () => {
    expect(buildSubdiario([], range).totals).toEqual({ total: 0, porImputacion: {} });
  });
  test("el CSV lleva fecha, comprobante, cliente, imputación y total con coma decimal", () => {
    const csv = subdiarioCsv(buildSubdiario([row({ id: "1", amount: 1500.5 })], range));
    expect(csv).toContain("10/12/2026");
    expect(csv).toContain("P-000005");
    expect(csv).toContain("1500,50");
    expect(csv).toContain("4.1.03 Dispensa (pedidos)");
  });
  test("el CSV neutraliza fórmulas en cliente y concepto", () => {
    const csv = subdiarioCsv(buildSubdiario([row({ id: "1", memberName: "=1+1", description: "@x" })], range));
    expect(csv).toContain(";'=1+1;");
    expect(csv).toContain(";'@x;");
  });
  test("una devolución lleva el total negativo sin apóstrofo", () => {
    const rows = [row({ id: "mov-1", amount: 1000 }), row({ id: "rev", kind: "egreso", origin: "reversa", amount: 1000, sourceId: "mov-1" })];
    expect(subdiarioCsv(buildSubdiario(rows, range))).toContain(";-1000,00");
  });
});
