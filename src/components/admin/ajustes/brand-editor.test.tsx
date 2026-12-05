import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { derivePalette } from "@/lib/brand/palette";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/admin/ajustes/marca/actions", () => ({ saveBranding: vi.fn(), uploadBrandLogo: vi.fn(), removeBrandLogo: vi.fn() }));

import { BrandEditor, ratioText } from "./brand-editor";
import { BRAND_NAME_MAX, BRAND_TAGLINE_MAX } from "@/lib/brand/limits";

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
    expect(html).toContain("mínimo 4,50");
    expect(html).toContain("Corregir automáticamente");
  });

  test("el texto dice los mismos límites que valida el servidor (constantes compartidas)", () => {
    const html = render();
    expect(html).toContain(`Hasta ${BRAND_NAME_MAX} caracteres`);
    expect(html).toContain(`hasta ${BRAND_TAGLINE_MAX} caracteres`);
    expect(html).toContain(`maxLength="${BRAND_NAME_MAX}"`);
  });

  test("contraste: si no llega al mínimo se redondea hacia abajo (nunca parece cumplir)", () => {
    expect(ratioText(4.499, true)).toBe("4,49");
    expect(ratioText(4.4999, true)).toBe("4,49");
    expect(ratioText(4.5)).toBe("4,50");
    expect(ratioText(3.2, true)).toBe("3,20");
  });

  test("sin columnas angostas: los campos pasan a dos columnas solo si el contenedor es ancho", () => {
    const html = render();
    expect(html).toContain("@container");
    expect(html).toContain("@xl:grid-cols-2");
    expect(html).not.toContain("sm:grid-cols-2 ");
  });
});
