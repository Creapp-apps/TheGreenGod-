import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
vi.mock("@/lib/auth/roles", () => ({ requirePermission: vi.fn(async () => ({ id: "u1", tenantId: T, role: "tesoreria" })) }));

const M1 = "11111111-1111-4111-8111-111111111111";
const M2 = "22222222-2222-4222-8222-222222222222";
const ACC = "33333333-3333-4333-8333-333333333333";
const tables: Record<string, unknown[]> = {};
const rpcArgs: Record<string, unknown>[] = [];

vi.mock("@/lib/tenant/db", () => ({
  getTenantDb: () => ({
    from: (table: string) => ({
      select: () => {
        const b: Record<string, unknown> = {
          order: () => b,
          eq: () => b,
          in: () => b,
          then: (res: (v: unknown) => unknown) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(res),
        };
        return b;
      },
    }),
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    rpc: async (_fn: string, args: Record<string, unknown>) => {
      rpcArgs.push(args);
      return { data: null, error: null };
    },
  }),
}));

import { listCuotas, registerPayment } from "./actions";

beforeEach(() => {
  rpcArgs.length = 0;
  tables.members = [
    { id: M1, first_name: "Ana", last_name: "Gómez", fee_amount: 60000, next_due_date: null },
    { id: M2, first_name: "Beto", last_name: "Pérez", fee_amount: 60000, next_due_date: null },
  ];
  tables.member_payments = [];
  tables.finance_accounts = [{ id: ACC, name: "Efectivo" }];
  tables.member_onboarding = [{ member_id: M1, alta_credit: 40000, alta_credit_used: 15000 }];
});

describe("listCuotas con crédito del alta", () => {
  test("cada socio trae el crédito del alta que le queda; sin incorporación, cero", async () => {
    const { rows } = await listCuotas("2026-12");
    expect(rows.find((r) => r.member_id === M1)?.credit_available).toBe(25000);
    expect(rows.find((r) => r.member_id === M2)?.credit_available).toBe(0);
  });
});

describe("registerPayment con monto 0 (la expensa la cubre el crédito)", () => {
  const base = { member_id: M1, period: "2026-12", account_id: ACC, paid_on: "2026-12-07" };

  test("acepta 0 y deja que el RPC decida si hay crédito que lo cubra", async () => {
    expect(await registerPayment({ ...base, amount: "0" })).toEqual({ ok: true });
    expect(rpcArgs[0]).toMatchObject({ p_amount: 0 });
  });

  test("un monto vacío o negativo sigue rechazado", async () => {
    expect((await registerPayment({ ...base, amount: "" })).ok).toBe(false);
    expect((await registerPayment({ ...base, amount: "-5" })).ok).toBe(false);
    expect(rpcArgs).toHaveLength(0);
  });
});
