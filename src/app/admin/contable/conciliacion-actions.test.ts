import { beforeEach, describe, expect, test, vi } from "vitest";
import { makeFakeDb, type FakeDb } from "@/lib/finanzas/testing/fake-db";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const perms: string[] = [];
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async (p: string) => {
    perms.push(p);
    return { id: "user-1", tenantId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", role: "tesoreria" };
  }),
}));
let fake: FakeDb;
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => fake.db }));

import { createMovementFromLine, getConciliacion, importStatement, reconcile, unreconcile } from "./conciliacion-actions";

const ACC = "11111111-1111-4111-8111-111111111111";
const M1 = "aaaaaaaa-0000-4000-8000-000000000001";
const M_OTHER_ACC = "aaaaaaaa-0000-4000-8000-000000000002";
const M_OTHER_AMT = "aaaaaaaa-0000-4000-8000-000000000003";
const M_SIGN = "aaaaaaaa-0000-4000-8000-000000000004";
const OTHER = "99999999-9999-4999-8999-999999999999";
const CSV = `Fecha;Concepto;Débito;Crédito\n15/12/2026;TRANSFERENCIA QUIROGA;;220.000,00\n16/12/2026;PAGO LUZ;35.400,25;\n`;

beforeEach(() => {
  perms.length = 0;
  fake = makeFakeDb(
    {
      finance_accounts: [
        { id: ACC, name: "BBVA", kind: "banco", channel: "digital", active: true },
        { id: OTHER, name: "Efectivo", kind: "efectivo", channel: "sede", active: true },
      ],
      finance_categories: [
        { id: "cat-in", kind: "ingreso", name: "Otros ingresos", active: true, accounting_account_id: null },
        { id: "cat-out", kind: "egreso", name: "Servicios", active: true, accounting_account_id: "imp-1" },
      ],
    },
    { statement_lines: [["account_id", "line_hash"]], reconciliations: [["line_id"], ["movement_id"]], finance_movements: [["source_type", "source_id"]] },
  );
});

const lineId = (desc: string) => fake.tables.statement_lines.find((l) => String(l.description).includes(desc))!.id as string;

describe("importStatement", () => {
  test("guarda la importación y las líneas nuevas, con el permiso finanzas", async () => {
    const r = await importStatement(ACC, "bbva", "extracto.csv", CSV);
    expect(r).toMatchObject({ ok: true, nuevas: 2, repetidas: 0 });
    expect(fake.tables.statement_lines.map((l) => l.amount)).toEqual([220000, -35400.25]);
    expect(fake.tables.statement_imports[0]).toMatchObject({ account_id: ACC, filename: "extracto.csv", imported_by: "user-1" });
    expect(perms).toContain("finanzas");
  });
  test("importar dos veces el mismo archivo no duplica líneas", async () => {
    await importStatement(ACC, "bbva", "extracto.csv", CSV);
    const r = await importStatement(ACC, "bbva", "extracto.csv", CSV);
    expect(r).toMatchObject({ ok: true, nuevas: 0, repetidas: 2 });
    expect(fake.tables.statement_lines).toHaveLength(2);
  });
  test("una caja de efectivo no recibe extractos", async () => {
    expect((await importStatement(OTHER, "bbva", "x.csv", CSV)).ok).toBe(false);
    expect(fake.tables.statement_lines ?? []).toHaveLength(0);
  });
  test("caja inexistente o archivo sin columnas reconocibles → error", async () => {
    expect((await importStatement("33333333-3333-4333-8333-333333333333", "bbva", "x.csv", CSV)).ok).toBe(false);
    expect((await importStatement(ACC, "bbva", "x.csv", "a;b\n1;2\n")).ok).toBe(false);
  });
});

describe("getConciliacion", () => {
  test("separa pendientes y sugiere el par por monto y fecha", async () => {
    await importStatement(ACC, "bbva", "e.csv", CSV);
    fake.tables.finance_movements = [{ id: M1, account_id: ACC, kind: "ingreso", amount: 220000, occurred_on: "2026-12-16", description: "Pedido P-5" }];
    const r = await getConciliacion(ACC);
    expect(r.lines).toHaveLength(2);
    expect(r.movements.map((m) => m.id)).toEqual([M1]);
    expect(r.suggestions).toEqual([expect.objectContaining({ lineId: lineId("QUIROGA"), movementId: M1 })]);
  });
  test("lo ya conciliado deja de figurar como pendiente", async () => {
    await importStatement(ACC, "bbva", "e.csv", CSV);
    fake.tables.finance_movements = [{ id: M1, account_id: ACC, kind: "ingreso", amount: 220000, occurred_on: "2026-12-15", description: "x" }];
    await reconcile(lineId("QUIROGA"), M1);
    const r = await getConciliacion(ACC);
    expect(r.lines.map((l) => l.description)).toEqual(["PAGO LUZ"]);
    expect(r.movements).toEqual([]);
  });
});

describe("reconcile / unreconcile", () => {
  test("concilia si coinciden caja y monto con signo", async () => {
    await importStatement(ACC, "bbva", "e.csv", CSV);
    fake.tables.finance_movements = [{ id: M1, account_id: ACC, kind: "ingreso", amount: 220000, occurred_on: "2026-12-15" }];
    expect((await reconcile(lineId("QUIROGA"), M1)).ok).toBe(true);
    expect(fake.tables.reconciliations[0]).toMatchObject({ movement_id: M1, reconciled_by: "user-1" });
  });
  test("rechaza movimiento de otra caja, de otro monto o de signo opuesto", async () => {
    await importStatement(ACC, "bbva", "e.csv", CSV);
    fake.tables.finance_movements = [
      { id: M_OTHER_ACC, account_id: OTHER, kind: "ingreso", amount: 220000, occurred_on: "2026-12-15" },
      { id: M_OTHER_AMT, account_id: ACC, kind: "ingreso", amount: 1, occurred_on: "2026-12-15" },
      { id: M_SIGN, account_id: ACC, kind: "egreso", amount: 220000, occurred_on: "2026-12-15" },
    ];
    for (const id of [M_OTHER_ACC, M_OTHER_AMT, M_SIGN]) expect((await reconcile(lineId("QUIROGA"), id)).ok).toBe(false);
    expect(fake.tables.reconciliations ?? []).toHaveLength(0);
  });
  test("un movimiento ya conciliado no se concilia dos veces", async () => {
    await importStatement(ACC, "bbva", "e.csv", `Fecha;Concepto;Importe\n15/12/2026;A;100,00\n15/12/2026;B;100,00\n`);
    fake.tables.finance_movements = [{ id: M1, account_id: ACC, kind: "ingreso", amount: 100, occurred_on: "2026-12-15" }];
    expect((await reconcile(lineId("A"), M1)).ok).toBe(true);
    expect((await reconcile(lineId("B"), M1)).ok).toBe(false);
  });
  test("deshacer borra la conciliación", async () => {
    await importStatement(ACC, "bbva", "e.csv", CSV);
    fake.tables.finance_movements = [{ id: M1, account_id: ACC, kind: "ingreso", amount: 220000, occurred_on: "2026-12-15" }];
    await reconcile(lineId("QUIROGA"), M1);
    expect((await unreconcile(lineId("QUIROGA"))).ok).toBe(true);
    expect(fake.tables.reconciliations).toHaveLength(0);
  });
});

describe("createMovementFromLine", () => {
  test("un débito crea un egreso con origen extracto y queda conciliado", async () => {
    await importStatement(ACC, "bbva", "e.csv", CSV);
    const id = lineId("PAGO LUZ");
    const r = await createMovementFromLine(id, "cat-out");
    expect(r.ok).toBe(true);
    expect(fake.tables.finance_movements[0]).toMatchObject({ kind: "egreso", amount: 35400.25, account_id: ACC, source_type: "extracto", source_id: id, category_id: "cat-out", accounting_account_id: "imp-1", channel: "digital", occurred_on: "2026-12-16" });
    expect(fake.tables.reconciliations[0]).toMatchObject({ line_id: id });
  });
  test("la categoría tiene que ser del mismo tipo que la línea", async () => {
    await importStatement(ACC, "bbva", "e.csv", CSV);
    expect((await createMovementFromLine(lineId("PAGO LUZ"), "cat-in")).ok).toBe(false);
    expect(fake.tables.finance_movements ?? []).toHaveLength(0);
  });
  test("una línea ya conciliada no genera otro movimiento", async () => {
    await importStatement(ACC, "bbva", "e.csv", CSV);
    fake.tables.finance_movements = [{ id: M1, account_id: ACC, kind: "egreso", amount: 35400.25, occurred_on: "2026-12-16" }];
    const id = lineId("PAGO LUZ");
    expect((await reconcile(id, M1)).ok).toBe(true);
    const r = await createMovementFromLine(id, "cat-out");
    expect(r.ok).toBe(false);
    expect(fake.tables.finance_movements).toHaveLength(1);
  });
  test("reintentar no duplica el movimiento", async () => {
    await importStatement(ACC, "bbva", "e.csv", CSV);
    const id = lineId("PAGO LUZ");
    await createMovementFromLine(id, "cat-out");
    fake.tables.reconciliations = []; // quedó sin conciliar (falló el segundo paso la primera vez)
    expect((await createMovementFromLine(id, "cat-out")).ok).toBe(true);
    expect(fake.tables.finance_movements).toHaveLength(1);
    expect(fake.tables.reconciliations).toHaveLength(1);
  });
});
