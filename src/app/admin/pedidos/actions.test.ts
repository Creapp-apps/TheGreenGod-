import { beforeEach, describe, expect, test, vi } from "vitest";
import { makeFakeDb, type FakeDb } from "@/lib/finanzas/testing/fake-db";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/tenant/storage", () => ({ getTenantStorage: () => ({}) }));
const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const perms: string[] = [];
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async (p: string) => {
    perms.push(p);
    return { id: "user-1", tenantId: T, role: "administracion" };
  }),
}));
let fake: FakeDb;
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => fake.db }));

import { cambiarEstado, cuentasParaCobro } from "./actions";

const ORDER = "11111111-1111-4111-8111-111111111111";
const MEMBER = "22222222-2222-4222-8222-222222222222";
const ACC_BBVA = "33333333-3333-4333-8333-333333333333";
const ACC_CASH = "44444444-4444-4444-8444-444444444444";

function seed(order: Record<string, unknown> = {}) {
  fake = makeFakeDb(
    {
      patient_orders: [{ id: ORDER, member_id: MEMBER, order_number: 5, status: "pago_por_verificar", total: 220000, delivery: "envio", proof_file: "p.pdf", ...order }],
      members: [{ id: MEMBER, first_name: "Thomás", last_name: "Quiroga", dni: "46982196", province: "Neuquén" }],
      finance_accounts: [
        { id: ACC_BBVA, name: "BBVA", kind: "banco", channel: "digital", active: true },
        { id: ACC_CASH, name: "Efectivo", kind: "efectivo", channel: "sede", active: true },
      ],
      finance_categories: [
        { id: "cat-ped", kind: "ingreso", name: "Pedidos (dispensa)", accounting_account_id: "imp-ped" },
        { id: "cat-dev", kind: "egreso", name: "Devoluciones", accounting_account_id: null },
      ],
    },
    { finance_movements: [["source_type", "source_id"]] },
  );
}
const movements = () => fake.tables.finance_movements ?? [];

beforeEach(() => {
  perms.length = 0;
  seed();
});

describe("cambiarEstado → pago_verificado", () => {
  test("sin datos de cobro no cambia el estado ni crea movimiento", async () => {
    const r = await cambiarEstado(ORDER, "pago_verificado");
    expect(r).toEqual({ ok: false, error: "cobro" });
    expect(fake.tables.patient_orders[0].status).toBe("pago_por_verificar");
    expect(movements()).toHaveLength(0);
  });

  test("transferencia: crea el ingreso del pedido y verifica", async () => {
    const r = await cambiarEstado(ORDER, "pago_verificado", undefined, { accountId: ACC_BBVA, method: "transferencia" });
    expect(r.ok).toBe(true);
    expect(fake.tables.patient_orders[0].status).toBe("pago_verificado");
    expect(movements()).toHaveLength(1);
    expect(movements()[0]).toMatchObject({ kind: "ingreso", amount: 220000, account_id: ACC_BBVA, source_type: "pedido", source_id: ORDER, channel: "digital", delivery_mode: "envio", member_id: MEMBER, received_by: "user-1", province: "Neuquén", category_id: "cat-ped" });
    expect(perms).toContain("pedidos");
  });

  test("repetir el cobro no duplica el movimiento (idempotente)", async () => {
    await cambiarEstado(ORDER, "pago_verificado", undefined, { accountId: ACC_BBVA, method: "transferencia" });
    // El pedido vuelve a quedar por verificar (p. ej. falló el cambio de estado) y se reintenta.
    fake.tables.patient_orders[0].status = "pago_por_verificar";
    const r = await cambiarEstado(ORDER, "pago_verificado", undefined, { accountId: ACC_BBVA, method: "transferencia" });
    expect(r.ok).toBe(true);
    expect(movements()).toHaveLength(1);
  });

  test("si el cobro anterior ya fue devuelto, un reintento no lo da por cobrado", async () => {
    await cambiarEstado(ORDER, "pago_verificado", undefined, { accountId: ACC_BBVA, method: "transferencia" });
    const ingreso = movements()[0];
    movements().push({ id: "rev-1", kind: "egreso", amount: 220000, account_id: ACC_BBVA, source_type: "reversa", source_id: ingreso.id });
    fake.tables.patient_orders[0].status = "pago_por_verificar";
    const r = await cambiarEstado(ORDER, "pago_verificado", undefined, { accountId: ACC_BBVA, method: "transferencia" });
    expect(r).toEqual({ ok: false, error: "error" });
    expect(fake.tables.patient_orders[0].status).toBe("pago_por_verificar");
  });

  test("el envío toma la jurisdicción de la dirección de entrega, no la del socio", async () => {
    seed({ delivery_address: "Thomás Quiroga · DNI 46982196 · 2804018898 · t@x.com · Belgrano 55, Cipolletti, Río Negro" });
    await cambiarEstado(ORDER, "pago_verificado", undefined, { accountId: ACC_BBVA, method: "transferencia" });
    expect(movements()[0]).toMatchObject({ province: "Río Negro", locality: "Cipolletti" });
  });

  test("un envío no se puede cobrar en efectivo", async () => {
    const r = await cambiarEstado(ORDER, "pago_verificado", undefined, { accountId: ACC_CASH, method: "efectivo" });
    expect(r).toEqual({ ok: false, error: "cobro" });
    expect(movements()).toHaveLength(0);
  });

  test("el medio de pago tiene que coincidir con el canal de la caja (transferencia no entra en la caja de efectivo)", async () => {
    const r = await cambiarEstado(ORDER, "pago_verificado", undefined, { accountId: ACC_CASH, method: "transferencia" });
    expect(r).toEqual({ ok: false, error: "cobro" });
    expect(movements()).toHaveLength(0);
    expect(fake.tables.patient_orders[0].status).toBe("pago_por_verificar");
  });

  test("retiro sin comprobante: pago en sede en efectivo, canal sede", async () => {
    seed({ delivery: "retiro", proof_file: null });
    const r = await cambiarEstado(ORDER, "pago_verificado", undefined, { accountId: ACC_CASH, method: "efectivo" });
    expect(r.ok).toBe(true);
    expect(movements()[0]).toMatchObject({ channel: "sede", payment_method: "efectivo", delivery_mode: "retiro", account_id: ACC_CASH });
  });

  test("retiro sin comprobante no admite transferencia", async () => {
    seed({ delivery: "retiro", proof_file: null });
    const r = await cambiarEstado(ORDER, "pago_verificado", undefined, { accountId: ACC_BBVA, method: "transferencia" });
    expect(r).toEqual({ ok: false, error: "cobro" });
  });

  test("una caja inactiva o ajena se rechaza", async () => {
    fake.tables.finance_accounts[0].active = false;
    const r = await cambiarEstado(ORDER, "pago_verificado", undefined, { accountId: ACC_BBVA, method: "transferencia" });
    expect(r).toEqual({ ok: false, error: "cobro" });
    expect(movements()).toHaveLength(0);
  });
});

describe("cambiarEstado → rechazado", () => {
  test("rechazar un pedido ya verificado crea la reversa del ingreso", async () => {
    await cambiarEstado(ORDER, "pago_verificado", undefined, { accountId: ACC_BBVA, method: "transferencia" });
    const r = await cambiarEstado(ORDER, "rechazado", "Comprobante falso");
    expect(r.ok).toBe(true);
    expect(movements()).toHaveLength(2);
    expect(movements()[1]).toMatchObject({ kind: "egreso", amount: 220000, source_type: "reversa", source_id: movements()[0].id, account_id: ACC_BBVA, category_id: "cat-dev", accounting_account_id: "imp-ped" });
  });

  test("rechazar un pedido que nunca se cobró no crea movimientos", async () => {
    const r = await cambiarEstado(ORDER, "rechazado", "No coincide");
    expect(r.ok).toBe(true);
    expect(movements()).toHaveLength(0);
  });
});

describe("cuentasParaCobro", () => {
  test("lista las cajas activas y recuerda la última usada para cobrar pedidos", async () => {
    fake.tables.finance_accounts[1].active = false;
    fake.tables.finance_movements = [
      { id: "m1", source_type: "pedido", account_id: ACC_CASH, created_at: "2026-12-01T10:00:00Z" },
      { id: "m2", source_type: "pedido", account_id: ACC_BBVA, created_at: "2026-12-10T10:00:00Z" },
      { id: "m3", source_type: "cuota", account_id: ACC_CASH, created_at: "2026-12-18T10:00:00Z" },
    ];
    const r = await cuentasParaCobro();
    expect(r.accounts.map((a) => a.name)).toEqual(["BBVA"]);
    expect(r.lastAccountId).toBe(ACC_BBVA);
    expect(perms).toContain("pedidos");
  });
});
