import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const maybeSingle = vi.fn();
const eq = vi.fn(() => ({ maybeSingle }));
const select = vi.fn(() => ({ eq }));
const from = vi.fn(() => ({ select }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));

import { DEFAULT_TENANT_ID } from "./constants";
import { resolveRequestTenant } from "./resolve";

describe("resolveRequestTenant", () => {
  beforeEach(() => vi.clearAllMocks());

  it("devuelve la ONG por defecto (TGG) si está activa", async () => {
    maybeSingle.mockResolvedValue({ data: { id: DEFAULT_TENANT_ID, slug: "the-green-god", name: "The Green God", status: "active" }, error: null });
    await expect(resolveRequestTenant()).resolves.toEqual({ id: DEFAULT_TENANT_ID, slug: "the-green-god", name: "The Green God" });
    expect(from).toHaveBeenCalledWith("tenants");
    expect(eq).toHaveBeenCalledWith("id", DEFAULT_TENANT_ID);
  });

  it.each(["suspended", "cancelled", "provisioning"])("lanza si la ONG está %s", async (status) => {
    maybeSingle.mockResolvedValue({ data: { id: DEFAULT_TENANT_ID, slug: "x", name: "X", status }, error: null });
    await expect(resolveRequestTenant()).rejects.toThrow(/no está activa/);
  });

  it("lanza si la ONG no existe", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(resolveRequestTenant()).rejects.toThrow(/no existe/);
  });

  it("lanza si la lectura falla", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(resolveRequestTenant()).rejects.toThrow(/boom/);
  });
});
