import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const calls: { filters: unknown[][] }[] = [];
let rows: { step: string; due_at: string | null }[] = [];
vi.mock("@/lib/tenant/db", () => ({
  getTenantDb: (tenantId: string) => ({
    from: () => ({
      select: () => {
        const c = { filters: [["tenant", tenantId]] as unknown[][] };
        calls.push(c);
        const b: Record<string, unknown> = {
          in: (...a: unknown[]) => (c.filters.push(["in", ...a]), b),
          limit: (n: number) => (c.filters.push(["limit", n]), b),
          then: (res: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(res),
        };
        return b;
      },
    }),
  }),
}));

import { countOverdue } from "./overdue";

beforeEach(() => {
  calls.length = 0;
  rows = [];
});

describe("countOverdue", () => {
  test("cuenta las tarjetas abiertas con vencimiento pasado, de la ONG que se le pasa", async () => {
    rows = [
      { step: "en_proceso", due_at: "2020-01-01T00:00:00Z" },
      { step: "en_revision_medica", due_at: "2999-01-01T00:00:00Z" },
      { step: "reprocann_tramite", due_at: null },
      { step: "en_proceso", due_at: "2021-01-01T00:00:00Z" },
    ];
    expect(await countOverdue("T1")).toBe(2);
    expect(calls[0].filters).toContainEqual(["tenant", "T1"]);
    expect(calls[0].filters).toContainEqual(["in", "step", ["en_proceso", "en_revision_medica", "reprocann_tramite"]]);
  });
  test("si la consulta falla devuelve 0 (el menú no se rompe)", async () => {
    rows = undefined as never;
    expect(await countOverdue("T1")).toBe(0);
  });
});
