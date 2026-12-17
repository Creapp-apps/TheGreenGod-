import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BrandIdentityProvider } from "@/components/brand/brand-identity";
import type { BrandIdentity } from "@/lib/brand/identity";
import { CollectibleCard } from "./collectible-card";

const ong: BrandIdentity = { name: "Mi Colectivo", markUrl: null, wordmarkUrl: null };
const withBrand = (el: React.ReactNode, brand = ong) => renderToString(<BrandIdentityProvider value={brand}>{el}</BrandIdentityProvider>);

describe("CollectibleCard", () => {
  it("muestra la ilustración del plan, el plan, el número, el socio y la marca de la ONG", () => {
    const html = withBrand(<CollectibleCard name="Juan Maza" number="0042" tier="Oro" arte="cosecha" sellos={0} />);
    expect(html).toContain('src="/tarjetas/cosecha.jpg"');
    expect(html).toContain("Oro");
    expect(html).toContain("0042");
    expect(html).toContain("Juan Maza");
    expect(html).toContain("Miembro");
    expect(html).toContain("Mi Colectivo");
    expect(html).not.toContain("MiONG");
  });
  it("siempre lleva el logo de la ONG cuando lo cargó (isotipo)", () => {
    const html = withBrand(<CollectibleCard name="A" number="1" tier="Plata" arte="laboratorio" />, { ...ong, markUrl: "https://cdn.test/marca.png" });
    expect(html).toContain("https://cdn.test/marca.png");
  });
  it("la marca es protagonista: un sticker grande (≥ 40 % del ancho), no un detalle de esquina", () => {
    const html = withBrand(<CollectibleCard name="A" number="1" tier="Plata" arte="laboratorio" />, { ...ong, markUrl: "https://cdn.test/marca.png" });
    expect(html).toContain('data-marca="hero"');
    const w = /src="https:\/\/cdn\.test\/marca\.png"[^>]*width:(\d+)cqw/.exec(html);
    expect(Number(w?.[1])).toBeGreaterThanOrEqual(40);
  });
  it("con logo cargado no se repite el nombre de la ONG como texto (el logo ya lo trae) ni se dibuja fondo blanco", () => {
    const html = withBrand(<CollectibleCard name="A" number="1" tier="Plata" arte="laboratorio" />, { ...ong, markUrl: "https://cdn.test/marca.png" });
    expect(html).not.toContain(">Mi Colectivo<");
    expect(html).not.toContain("#fff) drop-shadow");
  });
  it("sin isotipo cargado, el nombre de la ONG hace de logo grande", () => {
    const html = withBrand(<CollectibleCard name="A" number="1" tier="Plata" arte="laboratorio" />);
    expect(html).toContain('data-marca="hero"');
    expect(html).toContain("Mi Colectivo");
  });
  it("los sellos de permanencia: cinco espacios, tantos ganados como meses seguidos", () => {
    const html = withBrand(<CollectibleCard name="A" number="1" tier="Plata" arte="jardin" sellos={3} />);
    expect((html.match(/data-sello="on"/g) ?? []).length).toBe(3);
    expect((html.match(/data-sello="off"/g) ?? []).length).toBe(2);
  });
  it("describe la tarjeta en español para lectores de pantalla", () => {
    const html = withBrand(<CollectibleCard name="Ana" number="0007" tier="Bronce" arte="jardin" />);
    expect(html).toContain("Tarjeta Bronce de Ana");
  });
});
