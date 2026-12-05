import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const tenants = vi.fn();
const branding = vi.fn();
vi.mock("./db", () => ({
  createPlatformClient: () => ({
    from: (t: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: () => (t === "tenants" ? tenants() : branding()) }) }),
    }),
    storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn/${p}` } }) }) },
  }),
}));

import { getInactiveTenantBrand } from "./inactive-brand";

const ID = "00000000-0000-4000-8000-0000000000c3";
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("getInactiveTenantBrand", () => {
  it("lectura de tenants falla → marca base con el nombre firmado y sin logo (no lanza)", async () => {
    tenants.mockResolvedValue({ data: null, error: { code: "XX000" } });
    const b = await getInactiveTenantBrand(ID, "ONG Firmada");
    expect(b?.displayName).toBe("ONG Firmada");
    expect(b?.logoMarkUrl).toBeNull();
    expect(b?.logoWordmarkUrl).toBeNull();
  });

  it("ruta de logo fuera de <tenantId>/ → sin logo, no lanza", async () => {
    tenants.mockResolvedValue({ data: { name: "ONG S", status: "suspended" }, error: null });
    branding.mockResolvedValue({ data: { display_name: "ONG S", logo_mark_path: "otra-ong/logo.png", logo_wordmark_path: `${ID}/w.png` }, error: null });
    const b = await getInactiveTenantBrand(ID);
    expect(b?.logoMarkUrl).toBeNull();
    expect(b?.logoWordmarkUrl).toBe(`https://cdn/${ID}/w.png`);
  });

  it("ONG activa → null", async () => {
    tenants.mockResolvedValue({ data: { name: "A", status: "active" }, error: null });
    expect(await getInactiveTenantBrand(ID)).toBeNull();
  });
});
