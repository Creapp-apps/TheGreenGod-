import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BrandIdentityProvider } from "@/components/brand/brand-identity";
import type { BrandIdentity } from "@/lib/brand/identity";
import { CollectibleCard } from "./collectible-card";

const ong: BrandIdentity = { name: "Mi Colectivo", markUrl: null, wordmarkUrl: null };
const withBrand = (el: React.ReactNode, brand = ong) => renderToString(<BrandIdentityProvider value={brand}>{el}</BrandIdentityProvider>);

describe("CollectibleCard", () => {
  it("muestra la ilustración del plan, el plan, el número, y el socio", () => {
    const html = withBrand(<CollectibleCard name="Juan Maza" number="0042" tier="Oro" arte="cosecha" sellos={0} />);
    expect(html).toContain('src="/tarjetas/cosecha.jpg"');
    expect(html).toContain("Oro");
    expect(html).toContain("0042");
    expect(html).toContain("Juan Maza");
    expect(html).toContain("Miembro");
    expect(html).not.toContain("MiONG");
  });
  it("no dibuja el logo de la ONG sobre el arte (la ilustración ya es la protagonista)", () => {
    const html = withBrand(<CollectibleCard name="A" number="1" tier="Plata" arte="laboratorio" />, { ...ong, markUrl: "https://cdn.test/marca.png" });
    expect(html).not.toContain("https://cdn.test/marca.png");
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
