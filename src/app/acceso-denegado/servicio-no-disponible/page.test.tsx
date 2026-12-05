import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BASE_PALETTE } from "@/lib/brand/defaults";

vi.mock("server-only", () => ({}));
const notFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
vi.mock("next/navigation", () => ({ notFound: () => notFound() }));
const getTenant = vi.fn();
vi.mock("@/lib/tenant/current", () => ({ getTenant: () => getTenant() }));
const getInactiveTenantBrand = vi.fn();
vi.mock("@/lib/platform/inactive-brand", () => ({ getInactiveTenantBrand: (id: string, name?: string) => getInactiveTenantBrand(id, name) }));

import Page from "./page";

const brand = (id: string, displayName: string, primary: string) => ({
  tenantId: id,
  displayName,
  tagline: "frase interna",
  palette: { ...BASE_PALETTE, primaryDark: primary },
  logoMarkUrl: null,
  logoWordmarkUrl: null,
  faviconUrl: null,
  ogImageUrl: null,
});

beforeEach(() => vi.clearAllMocks());

describe("página de servicio no disponible", () => {
  it("muestra el nombre y la marca de ESA ONG (A/B/A/B), sin motivo ni fechas", async () => {
    const brands: Record<string, ReturnType<typeof brand>> = {
      a: brand("a", "ONG Alfa", "#112233"),
      b: brand("b", "ONG Beta", "#445566"),
    };
    for (const id of ["a", "b", "a", "b"]) {
      getTenant.mockResolvedValue({ id, slug: id, name: id, host: `${id}.test` });
      getInactiveTenantBrand.mockImplementation(async (t: string) => brands[t]);
      const html = renderToStaticMarkup(await Page());
      const mine = brands[id];
      const other = brands[id === "a" ? "b" : "a"];
      expect(html).toContain(mine.displayName);
      expect(html).not.toContain(other.displayName);
      expect(html.toLowerCase()).toContain(mine.palette.primaryDark);
      expect(html.toLowerCase()).not.toContain(other.palette.primaryDark);
      expect(html).toContain("Servicio no disponible");
      expect(html).not.toMatch(/motivo|suspendid|cancelad|pago|deuda|vence|\d{4}-\d{2}-\d{2}|frase interna/i);
      expect(getInactiveTenantBrand).toHaveBeenLastCalledWith(id, id);
    }
  });

  it("la lectura de la marca falla → renderiza igual con el nombre firmado y sin logo (nunca 500)", async () => {
    getTenant.mockResolvedValue({ id: "a", slug: "a", name: "ONG Alfa", host: "a.test" });
    getInactiveTenantBrand.mockRejectedValue(new Error("inactive_brand_read_failed"));
    const html = renderToStaticMarkup(await Page());
    expect(html).toContain("ONG Alfa");
    expect(html).toContain("Servicio no disponible");
    expect(html).not.toContain("<img");
  });

  it("ONG activa o en alta (sin marca inactiva) y host de plataforma → 404", async () => {
    getTenant.mockResolvedValue({ id: "a", slug: "a", name: "A", host: "a.test" });
    getInactiveTenantBrand.mockResolvedValue(null);
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
    getTenant.mockResolvedValue({ id: "00000000-0000-4000-8000-0000000000ff", slug: "_platform", name: "MiONG", host: "app.test" });
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
