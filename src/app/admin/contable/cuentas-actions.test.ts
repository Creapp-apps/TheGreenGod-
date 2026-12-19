import { beforeEach, describe, expect, test, vi } from "vitest";
import { makeFakeDb, type FakeDb } from "@/lib/finanzas/testing/fake-db";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const perms: string[] = [];
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async (p: string) => {
    perms.push(p);
    return { id: "u1", tenantId: T, role: "tesoreria" };
  }),
}));
let fake: FakeDb;
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => fake.db }));
let balances: { account_id: string; balance: number }[] = [];
vi.mock("@/lib/supabase/server", () => ({ createServerClient: async () => ({ rpc: async () => ({ data: balances, error: null }) }) }));

import { createAccount, createSuggestedAccounts, setAccountActive, setCategoryAccounting } from "./cuentas-actions";

const A1 = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  perms.length = 0;
  balances = [];
  fake = makeFakeDb({ finance_accounts: [{ id: A1, name: "Efectivo", kind: "efectivo", channel: "sede", institution: null, active: true }], finance_categories: [{ id: "c1", kind: "ingreso", name: "Donaciones", accounting_account_id: null }] });
});

describe("createAccount", () => {
  test("nombre vacío → error y no inserta", async () => {
    const r = await createAccount({ name: "  ", kind: "banco", channel: "digital" });
    expect(r.ok).toBe(false);
    expect(fake.writes).toHaveLength(0);
  });
  test("alta válida guarda canal e institución, y pide el permiso finanzas", async () => {
    const r = await createAccount({ name: "BBVA", kind: "banco", channel: "digital", institution: "BBVA" });
    expect(r.ok).toBe(true);
    expect(fake.writes[0]).toMatchObject({ op: "insert", table: "finance_accounts", rows: [{ name: "BBVA", kind: "banco", channel: "digital", institution: "BBVA" }] });
    expect(perms).toContain("finanzas");
  });
});

describe("createSuggestedAccounts", () => {
  test("crea solo las cajas que faltan por nombre", async () => {
    const r = await createSuggestedAccounts();
    expect(r).toMatchObject({ ok: true, created: 3 });
    expect(fake.tables.finance_accounts.map((a) => a.name).sort()).toEqual(["BBVA", "Efectivo", "MercadoPago digital", "MercadoPago sede"]);
  });
});

describe("setAccountActive", () => {
  test("no desactiva una caja con saldo distinto de cero", async () => {
    balances = [{ account_id: A1, balance: 1500 }];
    const r = await setAccountActive(A1, false);
    expect(r.ok).toBe(false);
    expect(fake.tables.finance_accounts[0].active).toBe(true);
  });
  test("desactiva una caja en cero y permite reactivarla", async () => {
    balances = [{ account_id: A1, balance: 0 }];
    expect((await setAccountActive(A1, false)).ok).toBe(true);
    expect(fake.tables.finance_accounts[0].active).toBe(false);
    expect((await setAccountActive(A1, true)).ok).toBe(true);
    expect(fake.tables.finance_accounts[0].active).toBe(true);
  });
});

describe("setCategoryAccounting", () => {
  test("asocia la categoría a una imputación de la ONG", async () => {
    const acc = "22222222-2222-4222-8222-222222222222";
    fake.tables.accounting_accounts = [{ id: acc, code: "4.1.04", name: "Donaciones", kind: "ingreso" }];
    expect((await setCategoryAccounting("c1", acc)).ok).toBe(true);
    expect(fake.tables.finance_categories[0].accounting_account_id).toBe(acc);
  });
  test("una imputación inexistente se rechaza", async () => {
    expect((await setCategoryAccounting("c1", "33333333-3333-4333-8333-333333333333")).ok).toBe(false);
  });
});
