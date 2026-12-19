import { describe, expect, test } from "vitest";
import { planBackfill, type BackfillOrder } from "./backfill";

const o = (over: Partial<BackfillOrder>): BackfillOrder => ({
  id: "o1",
  order_number: 5,
  member_id: "m1",
  member_name: "Thomás Quiroga",
  province: "Neuquén",
  status: "pago_verificado",
  total: 220000,
  delivery: "envio",
  proof_file: "p.pdf",
  submitted_at: "2026-12-18T20:20:00.000Z",
  ...over,
});
const opts = { accountId: "acc", categoryId: "cat", accountingAccountId: null, userId: "u1" };

describe("planBackfill", () => {
  test("crea el ingreso de los pedidos ya verificados en adelante, con la fecha del pedido", () => {
    const rows = planBackfill([o({}), o({ id: "o2", status: "entregado" }), o({ id: "o3", status: "preparado" }), o({ id: "o4", status: "en_camino" })], new Set(), opts);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ source_type: "pedido", source_id: "o1", occurred_on: "2026-12-18", amount: 220000, account_id: "acc", category_id: "cat", channel: "digital", payment_method: "transferencia" });
  });
  test("ignora borrador, por verificar y rechazados", () => {
    expect(planBackfill([o({ status: "borrador" }), o({ status: "pago_por_verificar" }), o({ status: "rechazado" })], new Set(), opts)).toHaveLength(0);
  });
  test("no repite los pedidos que ya tienen movimiento", () => {
    expect(planBackfill([o({})], new Set(["o1"]), opts)).toHaveLength(0);
  });
  test("retiro sin comprobante se asume efectivo en sede", () => {
    const [r] = planBackfill([o({ delivery: "retiro", proof_file: null })], new Set(), opts);
    expect(r).toMatchObject({ payment_method: "efectivo", channel: "sede", delivery_mode: "retiro" });
  });
  test("un pedido sin fecha de envío usa la fecha de hoy y no se cae", () => {
    const [r] = planBackfill([o({ submitted_at: null })], new Set(), opts);
    expect(r.occurred_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
