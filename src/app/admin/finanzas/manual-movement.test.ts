import { beforeEach, describe, expect, test, vi } from "vitest";
import { makeFakeDb, type FakeDb } from "@/lib/finanzas/testing/fake-db";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerClient: async () => ({}) }));
vi.mock("@/lib/auth/roles", () => ({ requirePermission: vi.fn(async () => ({ id: "u1", tenantId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", role: "tesoreria" })) }));
let fake: FakeDb;
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => fake.db }));

import { createMovement } from "./actions";

const ACC = "11111111-1111-4111-8111-111111111111";
const CAT = "22222222-2222-4222-8222-222222222222";
const IMP = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  fake = makeFakeDb({
    finance_accounts: [{ id: ACC, name: "BBVA", kind: "banco", channel: "digital", active: true }],
    finance_categories: [{ id: CAT, kind: "egreso", name: "Alquiler", active: true, accounting_account_id: IMP }],
  });
});

describe("createMovement (carga manual)", () => {
  test("queda marcado como manual, con el canal de la caja y la imputación de la categoría", async () => {
    const r = await createMovement({ account_id: ACC, kind: "egreso", amount: "150.000", category_id: CAT, occurred_on: "2026-12-10", description: "Alquiler dic" });
    expect(r.ok).toBe(true);
    expect(fake.tables.finance_movements[0]).toMatchObject({ source_type: "manual", channel: "digital", accounting_account_id: IMP, amount: 150000 });
  });
});
