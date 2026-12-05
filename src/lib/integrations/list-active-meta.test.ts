import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

const calls = vi.hoisted(() => ({ ops: [] as Array<[string, ...unknown[]]>, result: { data: [] as unknown[], error: null as { message: string } | null } }));
vi.mock("@/lib/platform/db", () => ({
  createPlatformClient: () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "not", "order", "limit"]) {
      q[m] = (...a: unknown[]) => (calls.ops.push([m, ...a]), q);
    }
    q.then = (f: (v: unknown) => unknown) => Promise.resolve(calls.result).then(f);
    return { from: (t: string) => (calls.ops.push(["from", t]), q) };
  },
}));

import { listActiveMetaTenants } from "./service";

beforeEach(() => {
  calls.ops = [];
  calls.result = { data: [{ tenant_id: "t1", public_identifiers: { ig_user_id: "1" } }], error: null };
});

describe("listActiveMetaTenants", () => {
  test("solo conectadas de ONG activas, ordenadas por last_polled_at asc con nulos primero", async () => {
    const r = await listActiveMetaTenants({});
    expect(r).toEqual([{ tenantId: "t1", publicIdentifiers: { ig_user_id: "1" } }]);
    expect(calls.ops).toContainEqual(["eq", "provider", "meta"]);
    expect(calls.ops).toContainEqual(["eq", "status", "connected"]);
    expect(calls.ops).toContainEqual(["eq", "tenants.status", "active"]);
    expect(calls.ops).toContainEqual(["order", "last_polled_at", { ascending: true, nullsFirst: true }]);
    expect(calls.ops.some((o) => o[0] === "limit")).toBe(false);
  });

  test("limit y requireIg se aplican", async () => {
    await listActiveMetaTenants({ requireIg: true, limit: 40 });
    expect(calls.ops).toContainEqual(["limit", 40]);
    expect(calls.ops).toContainEqual(["not", "public_identifiers->>ig_user_id", "is", null]);
  });

  test("rotateBy cambia la columna de rotación (inactividad rota por la suya, no por la de instagram-sync)", async () => {
    await listActiveMetaTenants({ rotateBy: "last_inactivity_run_at" });
    expect(calls.ops).toContainEqual(["order", "last_inactivity_run_at", { ascending: true, nullsFirst: true }]);
    expect(calls.ops).not.toContainEqual(["order", "last_polled_at", expect.anything()]);
  });

  test("error de base lanza", async () => {
    calls.result = { data: [], error: { message: "x" } };
    await expect(listActiveMetaTenants({})).rejects.toThrow("integrations_list_failed");
  });
});
