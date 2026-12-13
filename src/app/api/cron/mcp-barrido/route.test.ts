import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ authorized: false }));
vi.mock("@/lib/cron-auth", () => ({ isCronAuthorized: () => h.authorized }));
vi.mock("@/lib/mcp/sweep", () => ({
  listSweepTenantIds: async () => ["t1", "t2"],
  sweepTenant: async (id: string) => {
    if (id === "t2") throw new Error("boom");
    return { ended: 2 };
  },
}));

import { GET } from "./route";

describe("cron mcp-barrido", () => {
  test("sin CRON_SECRET válido → 401", async () => {
    h.authorized = false;
    expect((await GET(new Request("http://x/api/cron/mcp-barrido"))).status).toBe(401);
  });
  test("una ONG que falla no frena a la otra; la respuesta lleva solo conteos", async () => {
    h.authorized = true;
    const body = await (await GET(new Request("http://x/api/cron/mcp-barrido"))).json();
    expect(body).toMatchObject({ tenants: 2, ended: 2, failed: 1 });
    expect(JSON.stringify(body)).not.toContain("t1");
  });
});
