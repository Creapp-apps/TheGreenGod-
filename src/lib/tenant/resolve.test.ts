import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// El seam ya no lee la base: delega en getOngTenant() (header firmado por el proxy).
const getOngTenant = vi.fn();
vi.mock("./current", () => ({ getOngTenant: () => getOngTenant() }));
// Si alguien vuelve a importar el cliente admin, este mock lo delata.
const createPlatformClient = vi.fn();
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => createPlatformClient() }));

import { resolveRequestTenant } from "./resolve";

describe("resolveRequestTenant", () => {
  beforeEach(() => vi.clearAllMocks());

  it("devuelve { id, slug, name } de getOngTenant(), sin el host", async () => {
    getOngTenant.mockResolvedValue({ id: "t-a", slug: "ong-a", name: "ONG A", host: "ong-a.miong.com.ar" });
    await expect(resolveRequestTenant()).resolves.toEqual({ id: "t-a", slug: "ong-a", name: "ONG A" });
    expect(createPlatformClient).not.toHaveBeenCalled();
  });

  it("propaga el error de getOngTenant() (no cae a TGG)", async () => {
    getOngTenant.mockRejectedValue(new Error("sin firma"));
    await expect(resolveRequestTenant()).rejects.toThrow(/sin firma/);
    expect(createPlatformClient).not.toHaveBeenCalled();
  });
});
