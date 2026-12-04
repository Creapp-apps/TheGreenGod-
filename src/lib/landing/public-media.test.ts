import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/current", async () => (await import("@/lib/tenant/testing/request-ctx")).currentMock);
vi.mock("@/lib/tenant/db", async (orig) => (await import("@/lib/tenant/testing/request-ctx")).dbMock(await orig()));

import { assertAllScoped, instrumentedTenantDb } from "@/lib/tenant/testing/instrumented";
import { reqCtx, resetReqCtx, TENANT_A, TENANT_B } from "@/lib/tenant/testing/request-ctx";
import { DEFAULT_SLOTS } from "./media";
import { getLandingMedia } from "./public-media";

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("getLandingMedia", () => {
  test("consulta solo la ONG del Host", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    await getLandingMedia();
    expect(reqCtx.dbIds).toEqual([TENANT_A]);
    assertAllScoped(requests, TENANT_A);
  });

  test("el Host de B consulta B", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_B);
    resetReqCtx(db, TENANT_B);
    await getLandingMedia();
    assertAllScoped(requests, TENANT_B);
  });

  test("sin ONG resuelta → lanza", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    reqCtx.noTenant = true;
    await expect(getLandingMedia()).rejects.toMatchObject({ name: "TenantResolutionError" });
    expect(requests).toHaveLength(0);
  });

  test("ONG inactiva → lanza", async () => {
    const { db } = instrumentedTenantDb(TENANT_A, { active: false });
    resetReqCtx(db);
    await expect(getLandingMedia()).rejects.toMatchObject({ name: "TenantInactiveError" });
  });

  test("falla de la base → valores por defecto", async () => {
    resetReqCtx({ tenantId: TENANT_A, mode: "filter", from: () => { throw new Error("boom"); } } as never);
    expect(await getLandingMedia()).toEqual(DEFAULT_SLOTS);
  });
});
