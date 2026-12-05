import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));
vi.mock("@/app/login/actions", () => ({ signOut: async () => {} }));
vi.mock("@/lib/brand/branding", () => ({ getBranding: async () => ({ tenantId: "t", displayName: "ONG A", faviconUrl: null }) }));
vi.mock("@/components/brand/brand-style", () => ({ BrandStyle: () => null }));

import AccesoDenegadoPage from "./page";

// Una sesión vieja (sin la ONG en el token) cae acá hasta volver a entrar: la página ofrece cerrar sesión.
describe("AccesoDenegadoPage", () => {
  it("muestra un botón de cerrar sesión dentro de un form y no muestra el nombre de la ONG", async () => {
    const html = renderToStaticMarkup(await AccesoDenegadoPage());
    expect(html).not.toContain("ONG A");
    expect(html).toMatch(/<form[^>]*>[\s\S]*<button[^>]*type="submit"[^>]*>[\s\S]*Cerrar sesión[\s\S]*<\/button>[\s\S]*<\/form>/);
    expect(html).toContain("volvé a iniciar sesión");
  });
});
