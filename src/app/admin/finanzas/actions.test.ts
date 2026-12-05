import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
vi.mock("@/lib/auth/roles", () => ({ requirePermission: vi.fn(async () => ({ id: "u1", tenantId: T, role: "tesoreria" })) }));

type Sel = { table: string; cols: string; limit?: number };
const selects: Sel[] = [];
let movements: Record<string, unknown>[] = [];
let rpcFails = false;
const rpcCalls: string[] = [];

vi.mock("@/lib/tenant/db", () => ({
  getTenantDb: () => ({
    from: (table: string) => ({
      select: (cols: string) => {
        const st: Sel = { table, cols };
        selects.push(st);
        const b: Record<string, unknown> = {
          order: () => b,
          eq: () => b,
          gte: () => b,
          lte: () => b,
          limit: (n: number) => {
            st.limit = n;
            return b;
          },
          then: (res: (v: unknown) => unknown) => {
            const data =
              table === "finance_accounts"
                ? [
                    { id: "c1", name: "Caja", kind: "efectivo" },
                    { id: "c2", name: "Banco", kind: "banco" },
                  ]
                : table === "finance_categories"
                  ? []
                  : movements.slice(0, st.limit ?? movements.length);
            return Promise.resolve({ data, error: null }).then(res);
          },
        };
        return b;
      },
    }),
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    rpc: async (fn: string) => {
      rpcCalls.push(fn);
      if (rpcFails) return { data: null, error: { code: "XX000" } };
      return { data: [{ account_id: "c1", balance: "1234.5" }, { account_id: "c2", balance: -10 }], error: null };
    },
  }),
}));

import { getCaja } from "./actions";

beforeEach(() => {
  selects.length = 0;
  rpcCalls.length = 0;
  movements = [];
  rpcFails = false;
});

describe("getCaja", () => {
  test("getCaja devuelve los saldos de la RPC y no pide movimientos anidados", async () => {
    const r = await getCaja();
    expect(rpcCalls).toEqual(["finance_account_balances"]);
    expect(r.accounts).toEqual([
      { id: "c1", name: "Caja", kind: "efectivo", balance: 1234.5 },
      { id: "c2", name: "Banco", kind: "banco", balance: -10 },
    ]);
    const acc = selects.find((s) => s.table === "finance_accounts")!;
    expect(acc.cols).not.toContain("finance_movements");
    expect(acc.cols).not.toContain("opening_balance");
  });

  test("getCaja con 5000 movimientos sigue truncando la lista a 200 y los saldos son exactos", async () => {
    movements = Array.from({ length: 5000 }, (_, i) => ({ id: `m${i}`, kind: "ingreso", amount: "1", occurred_on: "2026-01-01", description: null, transfer_group_id: null, account: { name: "Caja" }, category: null, member: null }));
    const r = await getCaja();
    expect(r.movements).toHaveLength(200);
    expect(r.truncated).toBe(true);
    expect(selects.find((s) => s.table === "finance_movements")!.limit).toBe(201); // nunca trae los 5000
    expect(r.accounts.map((a) => a.balance)).toEqual([1234.5, -10]); // vienen de SQL, no de la lista truncada
  });

  test("si falla la RPC de saldos no se muestra $0: balance null (no disponible)", async () => {
    rpcFails = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await getCaja();
    expect(r.accounts.map((a) => a.balance)).toEqual([null, null]);
  });
});
