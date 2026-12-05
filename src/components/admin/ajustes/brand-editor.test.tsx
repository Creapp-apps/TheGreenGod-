import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { derivePalette } from "@/lib/brand/palette";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/admin/ajustes/marca/actions", () => ({ saveBranding: vi.fn(), uploadBrandLogo: vi.fn(), removeBrandLogo: vi.fn() }));

import { BrandEditor } from "./brand-editor";

const logos = { mark: null, wordmark: null, favicon: null, og: null };
const render = (palette = derivePalette("#336699")) =>
  renderToStaticMarkup(<BrandEditor maxLogoBytes={512_000} initial={{ displayName: "Mi ONG", tagline: "Cuidamos", palette, logos }} />);

describe("BrandEditor", () => {
  test("paleta válida: campos con etiqueta, vista previa en escritorio y celular, sin aviso de contraste", () => {
    const html = render();
    expect(html).toContain("Nombre visible");
    expect(html).toContain("Generar paleta desde mi color");
    expect(html).toContain("Escritorio");
    expect(html).toContain("Celular");
    expect(html).toContain("--color-pub-night");
    expect(html).not.toContain("Corregir automáticamente");
    for (const l of ["Isotipo", "Logo con nombre", "Ícono de pestaña", "Imagen para compartir"]) expect(html).toContain(l);
  });

  test("pares que no cumplen 4,5: se listan con su razón y se ofrece la corrección", () => {
    const html = render({ ...derivePalette("#336699"), night: "#102030", onNight: "#112131" });
    expect(html).toContain("Este color no se lee bien sobre el fondo. Te sugerimos este otro.");
    expect(html).toContain("El texto sobre el fondo oscuro");
    expect(html).toContain("mínimo 4,5");
    expect(html).toContain("Corregir automáticamente");
  });
});
