import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BASE_PALETTE } from "@/lib/brand/defaults";

vi.mock("server-only", () => ({}));
vi.mock("@/app/login/actions", () => ({ signOut: async () => {} }));
// La marca real: BrandStyle lee getBranding; se simula solo esa lectura (paleta base). BrandStyle es async (el render estático no
// la espera), así que dentro de la página se marca con un componente sincrónico y su salida real se verifica aparte.
vi.mock("@/lib/brand/branding", () => ({
  getBranding: async () => ({ tenantId: "t", displayName: "ONG A", faviconUrl: null, palette: BASE_PALETTE }),
}));
vi.mock("@/components/brand/brand-style", async (orig) => {
  const real = await orig<typeof import("@/components/brand/brand-style")>();
  return { BrandStyle: () => <style data-brand-style="">{"/*marca*/"}</style>, RealBrandStyle: real.BrandStyle };
});

import AccesoDenegadoPage from "./page";

// Una sesión vieja (sin la ONG en el token) cae acá hasta volver a entrar: la página ofrece cerrar sesión.
describe("AccesoDenegadoPage", () => {
  it("muestra un botón de cerrar sesión dentro de un form y no muestra el nombre de la ONG", async () => {
    const html = renderToStaticMarkup(await AccesoDenegadoPage());
    expect(html).not.toContain("ONG A");
    expect(html).toMatch(/<form[^>]*>[\s\S]*<button[^>]*type="submit"[^>]*>[\s\S]*Cerrar sesión[\s\S]*<\/button>[\s\S]*<\/form>/);
    expect(html).toContain("volvé a iniciar sesión");
  });

  it("renderiza marca y estructura (no cuerpo pelado): variables de la marca, cabecera con h1, main y texto", async () => {
    const { RealBrandStyle } = (await import("@/components/brand/brand-style")) as unknown as { RealBrandStyle: () => Promise<React.ReactElement> };
    const page = renderToStaticMarkup(await AccesoDenegadoPage());
    expect(page).toMatch(/<header[^>]*>[\s\S]*<h1[^>]*>Acceso denegado<\/h1>[\s\S]*<\/header>/);
    expect(page).toMatch(/<main[^>]*>[\s\S]*<p[^>]*>No tenés permiso[\s\S]*<\/main>/);
    expect(page).toContain("data-brand-style"); // la marca (BrandStyle) viaja con la página
    expect(renderToStaticMarkup(await RealBrandStyle())).toContain(`--color-pub-night:${BASE_PALETTE.night}`); // y emite las variables de la ONG
    // un solo h1 y el contenido principal dentro del contenedor de pantalla
    expect(page.match(/<h1/g)).toHaveLength(1);
  });
});
