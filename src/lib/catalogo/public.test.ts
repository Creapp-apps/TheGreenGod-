import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/current", async () => (await import("@/lib/tenant/testing/request-ctx")).currentMock);
vi.mock("@/lib/tenant/db", async (orig) => (await import("@/lib/tenant/testing/request-ctx")).dbMock(await orig()));

import { assertAllScoped, instrumentedTenantDb } from "@/lib/tenant/testing/instrumented";
import { reqCtx, resetReqCtx, TENANT_A, TENANT_B } from "@/lib/tenant/testing/request-ctx";
import { getPublishedStrains } from "./public";

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("getPublishedStrains", () => {
  test("consulta solo la ONG del Host (todo request lleva tenant_id de A)", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    await getPublishedStrains();
    expect(reqCtx.dbIds).toEqual([TENANT_A]);
    expect(requests.length).toBeGreaterThan(0);
    assertAllScoped(requests, TENANT_A);
    expect(requests[0].url).toContain("published=eq.true");
  });

  test("el Host de B consulta B: la ONG sale del Host, no de un valor fijo", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_B);
    resetReqCtx(db, TENANT_B);
    await getPublishedStrains();
    assertAllScoped(requests, TENANT_B);
    expect(() => assertAllScoped(requests, TENANT_A)).toThrow();
  });

  test("sin ONG resuelta (getOngTenant lanza) → lanza, no devuelve lista de ninguna ONG", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    reqCtx.noTenant = true;
    await expect(getPublishedStrains()).rejects.toMatchObject({ name: "TenantResolutionError" });
    expect(requests).toHaveLength(0);
  });

  test("ONG inactiva (TenantInactiveError) → lanza, no degrada a lista vacía", async () => {
    const { db } = instrumentedTenantDb(TENANT_A, { active: false });
    resetReqCtx(db);
    await expect(getPublishedStrains()).rejects.toMatchObject({ name: "TenantInactiveError" });
  });

  test("falla de la base → lista vacía (el sitio muestra 'próximamente')", async () => {
    const boom = { tenantId: TENANT_A, mode: "filter", from: () => { throw new Error("boom"); } };
    resetReqCtx(boom as never);
    expect(await getPublishedStrains()).toEqual([]);
  });
});
