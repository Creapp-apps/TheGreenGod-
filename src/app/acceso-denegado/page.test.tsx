import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/app/login/actions", () => ({ signOut: async () => {} }));

import AccesoDenegadoPage from "./page";

// Una sesión vieja (sin la ONG en el token) cae acá hasta volver a entrar: la página ofrece cerrar sesión.
describe("AccesoDenegadoPage", () => {
  it("muestra un botón de cerrar sesión dentro de un form", () => {
    const html = renderToStaticMarkup(<AccesoDenegadoPage />);
    expect(html).toMatch(/<form[^>]*>[\s\S]*<button[^>]*type="submit"[^>]*>[\s\S]*Cerrar sesión[\s\S]*<\/button>[\s\S]*<\/form>/);
    expect(html).toContain("volvé a iniciar sesión");
  });
});
