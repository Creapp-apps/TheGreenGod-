import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { derivePalette } from "@/lib/brand/palette";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/admin/ajustes/marca/actions", () => ({ saveBranding: vi.fn(), uploadBrandLogo: vi.fn(), removeBrandLogo: vi.fn() }));

import { BrandEditor, ratioText } from "./brand-editor";
import { BrandProgressModal } from "./brand-progress-modal";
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

  describe("modal de progreso", () => {
    const modal = (phase: "preparing" | "uploading" | "done" | "error", message?: string, open = true) =>
      renderToStaticMarkup(<BrandProgressModal phase={phase} message={message} open={open} onClose={() => {}} />);

    test("preparing → uploading → done: mensajes, status accesible y blur", () => {
      const a = modal("preparing");
      expect(a).toContain("Fabricando tu logo…");
      expect(a).toContain('role="status"');
      expect(a).toContain('aria-live="polite"');
      expect(a).toContain("backdrop-blur-sm");
      expect(a).toContain("motion-reduce:animate-none");
      expect(modal("uploading")).toContain("Guardando…");
      expect(modal("done")).toContain("¡Listo!");
      expect(modal("done", undefined, false)).toContain("opacity-0");
    });

    test("error: muestra el mensaje y un botón Cerrar", () => {
      const e = modal("error", "No pudimos leer la imagen.");
      expect(e).toContain("No pudimos leer la imagen.");
      expect(e).toContain('role="alert"');
      expect(e).toContain("Cerrar");
      expect(modal("uploading")).not.toContain("Cerrar");
    });

    test("el editor no muestra el modal hasta elegir un archivo", () => {
      expect(render()).not.toContain("backdrop-blur-sm");
    });
  });
});
