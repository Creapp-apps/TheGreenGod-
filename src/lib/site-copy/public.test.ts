import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/current", async () => (await import("@/lib/tenant/testing/request-ctx")).currentMock);
vi.mock("@/lib/tenant/db", async (orig) => (await import("@/lib/tenant/testing/request-ctx")).dbMock(await orig()));

import { assertAllScoped, instrumentedTenantDb } from "@/lib/tenant/testing/instrumented";
import { reqCtx, resetReqCtx, TENANT_A, TENANT_B } from "@/lib/tenant/testing/request-ctx";
import { DEFAULT_SITE_COPY, fillSiteCopy } from "./copy";
import { getSiteCopy } from "./public";

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("getSiteCopy", () => {
  test("consulta solo la ONG del Host", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    await getSiteCopy();
    expect(new Set(reqCtx.dbIds)).toEqual(new Set([TENANT_A]));
    assertAllScoped(requests, TENANT_A);
  });

  test("el Host de B consulta B", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_B);
    resetReqCtx(db, TENANT_B);
    await getSiteCopy();
    assertAllScoped(requests, TENANT_B);
  });

  test("sin ONG resuelta → lanza (no cae a los textos por defecto ni a otra ONG)", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    reqCtx.noTenant = true;
    await expect(getSiteCopy()).rejects.toMatchObject({ name: "TenantResolutionError" });
    expect(requests).toHaveLength(0);
  });

  test("ONG inactiva → lanza", async () => {
    const { db } = instrumentedTenantDb(TENANT_A, { active: false });
    resetReqCtx(db);
    await expect(getSiteCopy()).rejects.toMatchObject({ name: "TenantInactiveError" });
  });

  test("falla de la base → textos originales", async () => {
    resetReqCtx({ tenantId: TENANT_A, mode: "filter", from: () => { throw new Error("boom"); } } as never);
    // Sin datos de la ONG: textos originales con el nombre neutro de la plataforma (nunca el de otra ONG).
    expect(await getSiteCopy()).toEqual(fillSiteCopy(DEFAULT_SITE_COPY, { name: "MiONG", legalName: null, email: null, phone: null, address: null }));
  });
});
