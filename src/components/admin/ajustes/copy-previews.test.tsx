import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { GroupPreview } from "./copy-previews";
import { DEFAULT_COPY, DEFAULT_FAQ, GROUPS } from "@/lib/site-copy/schema";

describe("vistas previas", () => {
  for (const g of GROUPS) {
    it(`${g.id}: se arma con los originales y muestra cada campo`, () => {
      const html = renderToStaticMarkup(<GroupPreview group={g.id} v={DEFAULT_COPY} faq={DEFAULT_FAQ} focus={null} mobile={false} />);
      expect(html.length).toBeGreaterThan(50);
      // Cada campo del grupo aparece en la vista previa (marcado con data-pv) — salvo la lista de FAQ, que es aparte.
      for (const f of g.fields) expect(html, f.key).toContain(`data-pv="${f.key}"`);
    });
  }
  it("marca el campo enfocado", () => {
    const html = renderToStaticMarkup(<GroupPreview group="hero" v={DEFAULT_COPY} faq={DEFAULT_FAQ} focus="hero.headline" mobile />);
    expect(html).toMatch(/data-pv="hero.headline"[^>]*outline-pub-lime|outline-pub-lime[^>]*data-pv="hero.headline"/);
  });
  it("refleja el texto editado, con resaltado", () => {
    const html = renderToStaticMarkup(<GroupPreview group="contact" v={{ ...DEFAULT_COPY, "contact.title": "Hablemos *hoy*" }} faq={DEFAULT_FAQ} focus={null} mobile={false} />);
    expect(html).toContain("Hablemos ");
    expect(html).toContain('<span class="text-pub-lime">hoy</span>');
  });
});
