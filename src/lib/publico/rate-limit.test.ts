import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/current", async () => (await import("@/lib/tenant/testing/request-ctx")).currentMock);
vi.mock("@/lib/tenant/db", async (orig) => (await import("@/lib/tenant/testing/request-ctx")).dbMock(await orig()));

import { assertAllScoped, instrumentedTenantDb } from "@/lib/tenant/testing/instrumented";
import { reqCtx, resetReqCtx, TENANT_A, TENANT_B } from "@/lib/tenant/testing/request-ctx";
import { rateLimit } from "./rate-limit";

// Tabla public_submissions compartida por las dos ONG; el cliente de cada una solo ve y escribe lo suyo,
// como hace getTenantDb (filtro tenant_id en select, tenant_id en cada fila insertada).
const store: { tenant_id: string; kind: string; ip_hash: string | null; identity_hash: string | null; created_at: string }[] = [];

function tenantDb(tenantId: string) {
  return {
    tenantId,
    mode: "filter",
    from: (table: string) => {
      if (table !== "public_submissions") throw new Error(`tabla inesperada ${table}`);
      return {
        select: () => {
          const f: Record<string, unknown> = {};
          const b: Record<string, unknown> = {};
          b.eq = (k: string, v: unknown) => ((f[k] = v), b);
          b.gte = () => b;
          b.then = (res: (v: unknown) => unknown) =>
            Promise.resolve({
              count: store.filter((r) => r.tenant_id === tenantId && Object.entries(f).every(([k, v]) => (r as Record<string, unknown>)[k] === v)).length,
              error: null,
            }).then(res);
          return b;
        },
        insert: async (row: Record<string, string | null>) => {
          store.push({ tenant_id: tenantId, created_at: new Date().toISOString(), ...row } as (typeof store)[number]);
          return { error: null };
        },
      };
    },
  };
}

beforeEach(() => {
  store.length = 0;
});

describe("rateLimit por ONG", () => {
  test("10 envíos en B no bloquean a A", async () => {
    resetReqCtx(tenantDb(TENANT_B) as never, TENANT_B);
    for (let i = 0; i < 10; i++) expect(await rateLimit("lead", "ip-1", null)).toBe(false);
    expect(await rateLimit("lead", "ip-1", null)).toBe(true); // B ya está al límite
    resetReqCtx(tenantDb(TENANT_A) as never, TENANT_A);
    expect(await rateLimit("lead", "ip-1", null)).toBe(false); // A, misma IP: sin bloqueo
    expect(store.filter((r) => r.tenant_id === TENANT_A)).toHaveLength(1);
  });

  test("el límite por identidad (3) tampoco cruza ONG", async () => {
    resetReqCtx(tenantDb(TENANT_B) as never, TENANT_B);
    for (let i = 0; i < 3; i++) await rateLimit("booking", null, "persona-x");
    expect(await rateLimit("booking", null, "persona-x")).toBe(true);
    resetReqCtx(tenantDb(TENANT_A) as never, TENANT_A);
    expect(await rateLimit("booking", null, "persona-x")).toBe(false);
  });

  test("consultas e insert reales de getTenantDb: todo lleva la ONG del Host", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    expect(await rateLimit("lead", "ip-1", "id-1")).toBe(false);
    expect(reqCtx.dbIds.every((id) => id === TENANT_A)).toBe(true);
    expect(requests.filter((r) => r.method === "HEAD" || r.method === "GET").length).toBe(2);
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(1);
    assertAllScoped(requests, TENANT_A);
  });

  test("sin ONG firmada → lanza (no cae a un contador global)", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    reqCtx.noTenant = true;
    await expect(rateLimit("lead", "ip-1", "id-1")).rejects.toMatchObject({ name: "TenantResolutionError" });
    expect(requests).toHaveLength(0);
  });
});
