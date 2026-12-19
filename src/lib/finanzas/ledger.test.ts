import { describe, expect, test } from "vitest";
import { buildOrderIncome, buildReversal, channelFor, classifyOrigin, methodsFor, proofAmountDiff, type OrderIncomeInput } from "./ledger";

const base: OrderIncomeInput = {
  orderId: "11111111-1111-4111-8111-111111111111",
  orderNumber: "P-000005",
  memberId: "22222222-2222-4222-8222-222222222222",
  memberName: "Thomás Nahuel Quiroga",
  total: 220000,
  accountId: "33333333-3333-4333-8333-333333333333",
  method: "transferencia",
  delivery: "envio",
  occurredOn: "2026-12-18",
  receivedBy: "44444444-4444-4444-8444-444444444444",
  province: "Neuquén",
  locality: "Neuquén",
  categoryId: "55555555-5555-4555-8555-555555555555",
  accountingAccountId: null,
};

describe("channelFor", () => {
  test("transferencia es digital; el resto se cobra en sede", () => {
    expect(channelFor("transferencia")).toBe("digital");
    expect(channelFor("efectivo")).toBe("sede");
    expect(channelFor("mercadopago_qr")).toBe("sede");
    expect(channelFor("otro")).toBe("sede");
  });
});

describe("methodsFor", () => {
  test("el envío se paga solo por transferencia adelantada", () => {
    expect(methodsFor("envio", false)).toEqual(["transferencia"]);
    expect(methodsFor("envio", true)).toEqual(["transferencia"]);
  });
  test("retiro con comprobante es transferencia; sin comprobante es pago en sede", () => {
    expect(methodsFor("retiro", true)).toEqual(["transferencia"]);
    const sede = methodsFor("retiro", false);
    expect(sede).toEqual(["efectivo", "mercadopago_qr", "otro"]);
    expect(sede).not.toContain("transferencia");
  });
});

describe("proofAmountDiff", () => {
  test("coincide dentro de la tolerancia de 0,5 %", () => {
    expect(proofAmountDiff(220000, "220.000")).toEqual({ status: "coincide" });
    expect(proofAmountDiff(220000, "220.900")).toEqual({ status: "coincide" });
  });
  test("difiere cuando el monto leído se aparta del total", () => {
    expect(proofAmountDiff(220000, "200.000")).toEqual({ status: "difiere", diff: 20000 });
  });
  test("sin dato cuando no hay monto o no se entiende", () => {
    expect(proofAmountDiff(220000, undefined)).toEqual({ status: "sin_dato" });
    expect(proofAmountDiff(220000, "abc")).toEqual({ status: "sin_dato" });
  });
});

describe("buildOrderIncome", () => {
  test("arma el ingreso del pedido con origen, canal y jurisdicción", () => {
    const row = buildOrderIncome(base);
    expect(row).toMatchObject({
      kind: "ingreso",
      amount: 220000,
      source_type: "pedido",
      source_id: base.orderId,
      payment_method: "transferencia",
      delivery_mode: "envio",
      channel: "digital",
      member_id: base.memberId,
      received_by: base.receivedBy,
      created_by: base.receivedBy,
      province: "Neuquén",
      category_id: base.categoryId,
      description: "Pedido P-000005 — Thomás Nahuel Quiroga",
    });
  });
  test("un pago en sede en efectivo queda con canal sede", () => {
    expect(buildOrderIncome({ ...base, method: "efectivo", delivery: "retiro" }).channel).toBe("sede");
  });
});

describe("buildReversal", () => {
  test("es un egreso del mismo monto que apunta al original", () => {
    const row = buildReversal(
      { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", account_id: base.accountId, amount: 220000, member_id: base.memberId, description: "Pedido P-000005 — X", source_id: base.orderId },
      "2026-12-19",
      "66666666-6666-4666-8666-666666666666",
      base.receivedBy,
    );
    expect(row).toMatchObject({ kind: "egreso", amount: 220000, source_type: "reversa", source_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", account_id: base.accountId, occurred_on: "2026-12-19" });
    expect(row.description).toBe("Devolución — Pedido P-000005 — X");
  });
});

describe("classifyOrigin", () => {
  const ctx = { cuotaMovementIds: new Set(["mov-cuota"]), compraMovementIds: new Set(["mov-compra"]) };
  const m = (o: Record<string, unknown>) => ({ id: "x", source_type: null, transfer_group_id: null, category_name: null, ...o });
  test("lo que ya trae origen lo conserva", () => {
    expect(classifyOrigin(m({ source_type: "pedido" }), ctx)).toBe("pedido");
    expect(classifyOrigin(m({ source_type: "donacion" }), ctx)).toBe("donacion");
  });
  test("las cuotas y compras de antes se reconocen por su tabla", () => {
    expect(classifyOrigin(m({ id: "mov-cuota" }), ctx)).toBe("cuota");
    expect(classifyOrigin(m({ id: "mov-compra" }), ctx)).toBe("compra");
  });
  test("el canon de alta se reconoce por su categoría", () => {
    expect(classifyOrigin(m({ category_name: "Alta de socio" }), ctx)).toBe("canon");
  });
  test("una transferencia entre cajas no es ingreso ni egreso", () => {
    expect(classifyOrigin(m({ transfer_group_id: "g1", source_type: "manual" }), ctx)).toBe("transferencia");
  });
  test("lo demás es carga manual", () => {
    expect(classifyOrigin(m({}), ctx)).toBe("manual");
  });
});
