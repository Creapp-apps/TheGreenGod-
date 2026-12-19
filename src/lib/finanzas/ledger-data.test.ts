import { describe, expect, test, vi } from "vitest";
import { makeFakeDb } from "./testing/fake-db";

vi.mock("server-only", () => ({}));
import { loadLedger } from "./ledger-data";

const mov = (o: Record<string, unknown>) => ({ account_id: "a1", kind: "ingreso", amount: 100, category_id: null, occurred_on: "2026-12-10", description: null, member_id: null, transfer_group_id: null, source_type: null, source_id: null, channel: null, delivery_mode: null, payment_method: null, province: null, locality: null, accounting_account_id: null, ...o });

describe("loadLedger", () => {
  const fake = makeFakeDb({
    finance_accounts: [{ id: "a1", name: "BBVA" }],
    finance_categories: [{ id: "c1", name: "Cuotas de socios", accounting_account_id: "imp1" }],
    accounting_accounts: [{ id: "imp1", code: "4.1.01", name: "Cuotas de socios" }],
    members: [{ id: "m1", first_name: "Juan", last_name: "Delfanti" }],
    member_payments: [{ movement_id: "mv-cuota" }],
    purchases: [{ movement_id: "mv-compra" }],
    finance_movements: [
      mov({ id: "mv-pedido", source_type: "pedido", source_id: "o1", member_id: "m1", channel: "digital", delivery_mode: "envio", payment_method: "transferencia", province: "Neuquén", amount: 220000 }),
      mov({ id: "mv-cuota", category_id: "c1", member_id: "m1" }),
      mov({ id: "mv-compra", kind: "egreso" }),
      mov({ id: "mv-transf", transfer_group_id: "g1" }),
      mov({ id: "mv-viejo", occurred_on: "2026-01-01" }),
    ],
  });

  test("arma las filas del rango con nombres, imputación y origen deducido", async () => {
    const rows = await loadLedger(fake.db as never, { from: "2026-12-01", to: "2026-12-31" });
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(rows).toHaveLength(4);
    expect(by["mv-pedido"]).toMatchObject({ origin: "pedido", memberName: "Juan Delfanti", accountName: "BBVA", channel: "digital", deliveryMode: "envio", province: "Neuquén", sourceId: "o1", amount: 220000 });
    expect(by["mv-cuota"]).toMatchObject({ origin: "cuota", categoryName: "Cuotas de socios", accountingCode: "4.1.01", accountingName: "Cuotas de socios" });
    expect(by["mv-compra"].origin).toBe("compra");
    expect(by["mv-transf"].origin).toBe("transferencia");
  });
});
