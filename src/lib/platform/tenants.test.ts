import { describe, expect, test, vi } from "vitest";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";

vi.mock("server-only", () => ({}));
import { listActiveTenantIds } from "./tenants";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

/** Cliente falso que aplica eq/neq sobre filas de tenants. */
function fakeClient(rows: { id: string; status: string }[], error: { message: string } | null = null) {
  const calls: [string, ...unknown[]][] = [];
  const filters: ((r: { id: string; status: string }) => boolean)[] = [];
  const b: Record<string, unknown> = {
    select: (c: string) => (calls.push(["select", c]), b),
    eq: (c: string, v: string) => (calls.push(["eq", c, v]), filters.push((r) => r[c as "id" | "status"] === v), b),
    neq: (c: string, v: string) => (calls.push(["neq", c, v]), filters.push((r) => r[c as "id" | "status"] !== v), b),
    order: () => b,
    then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
      Promise.resolve(error ? { data: null, error } : { data: rows.filter((r) => filters.every((f) => f(r))), error: null }).then(ok, ko),
  };
  return { client: { from: (t: string) => (calls.push(["from", t]), b) } as never, calls };
}

describe("listActiveTenantIds", () => {
  test("devuelve solo las ONG activas y excluye _platform y las no activas", async () => {
    const { client, calls } = fakeClient([
      { id: A, status: "active" },
      { id: B, status: "suspended" },
      { id: PLATFORM_TENANT_ID, status: "active" },
      { id: "33333333-3333-4333-8333-333333333333", status: "provisioning" },
    ]);
    expect(await listActiveTenantIds(client)).toEqual([A]);
    expect(calls).toContainEqual(["from", "tenants"]);
    expect(calls).toContainEqual(["eq", "status", "active"]);
    expect(calls).toContainEqual(["neq", "id", PLATFORM_TENANT_ID]);
  });

  test("sin ONG activas: lista vacía", async () => {
    expect(await listActiveTenantIds(fakeClient([{ id: B, status: "cancelled" }]).client)).toEqual([]);
  });

  test("un error de la base lanza (nunca una lista parcial)", async () => {
    await expect(listActiveTenantIds(fakeClient([], { message: "boom" }).client)).rejects.toThrow(/listActiveTenantIds/);
  });
});
