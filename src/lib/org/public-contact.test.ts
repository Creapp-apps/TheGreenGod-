import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/current", async () => (await import("@/lib/tenant/testing/request-ctx")).currentMock);
vi.mock("@/lib/tenant/db", async (orig) => (await import("@/lib/tenant/testing/request-ctx")).dbMock(await orig()));

import { assertAllScoped, instrumentedTenantDb } from "@/lib/tenant/testing/instrumented";
import { reqCtx, resetReqCtx, TENANT_A, TENANT_B } from "@/lib/tenant/testing/request-ctx";
import { getPrivacyContactEmail, getPublicContact } from "./public-contact";

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe.each([
  ["getPublicContact", getPublicContact, { email: null, phone: null, address: null, legalName: null, cuit: null, reprocann: null }],
  ["getPrivacyContactEmail", getPrivacyContactEmail, null],
] as const)("%s", (_name, fn, fallback) => {
  test("consulta solo la ONG del Host", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    await fn();
    expect(reqCtx.dbIds).toEqual([TENANT_A]);
    expect(requests.length).toBeGreaterThan(0);
    assertAllScoped(requests, TENANT_A);
  });

  test("el Host de B consulta B", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_B);
    resetReqCtx(db, TENANT_B);
    await fn();
    assertAllScoped(requests, TENANT_B);
  });

  test("sin ONG resuelta (getOngTenant lanza) → lanza, no devuelve datos de ninguna ONG", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    reqCtx.noTenant = true;
    await expect(fn()).rejects.toMatchObject({ name: "TenantResolutionError" });
    expect(requests).toHaveLength(0);
  });

  test("ONG inactiva → lanza", async () => {
    const { db } = instrumentedTenantDb(TENANT_A, { active: false });
    resetReqCtx(db);
    await expect(fn()).rejects.toMatchObject({ name: "TenantInactiveError" });
  });

  test("falla de la base → no muestra nada", async () => {
    resetReqCtx({ tenantId: TENANT_A, mode: "filter", from: () => { throw new Error("boom"); } } as never);
    expect(await fn()).toEqual(fallback);
  });
});
