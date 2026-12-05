import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { derivePalette } from "@/lib/brand/palette";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/admin/ajustes/marca/actions", () => ({ saveBranding: vi.fn(), uploadBrandLogo: vi.fn(), removeBrandLogo: vi.fn() }));

import { BrandEditor, ratioText } from "./brand-editor";
import { PHASE_PROGRESS, PREPARING_CAP, preparingStep } from "@/lib/brand/upload-flow";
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

  test("los selectores de color usan el ColorInput propio, no el nativo", () => {
    const html = render();
    expect(html).not.toContain('type="color"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain("Color principal: ");
    expect(html).toContain("Tu color de marca: ");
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

  const renderLogos = (l: Partial<Record<keyof typeof logos, string | null>>) =>
    renderToStaticMarkup(<BrandEditor maxLogoBytes={512_000} initial={{ displayName: "Mi ONG", tagline: "Cuidamos", palette: derivePalette("#336699"), logos: { ...logos, ...l } }} />);
  const count = (html: string, w: string) => html.split(`>${w}</span>`).length - 1;

  test("ONG nueva (todo vacío): 4 Faltante y aviso con 4 de 4", () => {
    const html = renderLogos({});
    expect(count(html, "Faltante")).toBe(4);
    expect(count(html, "Cargado")).toBe(0);
    expect(html).toContain("Faltan 4 de 4 elementos de marca: completalos para que la web y el sistema muestren la identidad de la ONG.");
  });

  test("parcial: solo faltan los que no tienen archivo", () => {
    const html = renderLogos({ mark: "https://x/a.png", og: "https://x/b.png" });
    expect(count(html, "Faltante")).toBe(2);
    expect(count(html, "Cargado")).toBe(2);
    expect(html).toContain("Faltan 2 de 4 elementos de marca");
  });

  test("completo: 4 Cargado y sin aviso", () => {
    const u = "https://x/a.png";
    const html = renderLogos({ mark: u, wordmark: u, favicon: u, og: u });
    expect(count(html, "Cargado")).toBe(4);
    expect(count(html, "Faltante")).toBe(0);
    expect(html).not.toContain("elementos de marca");
  });

  describe("subida con FileUploadCard", () => {
    test("cada logo tiene su zona de carga compacta, con los tipos aceptados", () => {
      const html = render();
      expect(html.split('data-compact="true"').length - 1).toBe(4);
      expect(html).toContain('accept="image/png,image/jpeg,image/webp"');
      expect(html).toContain("Elegí un archivo o arrastralo acá.");
      expect(html).toContain("Examinar archivo");
      expect(html).not.toContain("backdrop-blur-sm");
    });

    test("con logo cargado ofrece cambiarlo", () => {
      expect(renderLogos({ mark: "https://x/a.png" })).toContain("Cambiar isotipo");
    });

    test("el progreso pasa por las fases con los mensajes amistosos", () => {
      expect(preparingStep(0)).toEqual({ message: "Fabricando tu logo…", progress: PHASE_PROGRESS.preparing });
      expect(preparingStep(1).message).toBe("Comprimiendo peso…");
      expect(preparingStep(2).message).toBe("Ajustando tamaño…");
      expect(preparingStep(3).message).toBe("Fabricando tu logo…");
      expect(preparingStep(50).progress).toBe(PREPARING_CAP);
      expect(PHASE_PROGRESS.uploading).toBeGreaterThan(PREPARING_CAP);
      expect(PHASE_PROGRESS.done).toBe(100);
    });
  });
});
