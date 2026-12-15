"use client";

import { useBrandIdentity } from "@/components/brand/brand-identity";

const LIME = "var(--color-pub-lime)";
const mix = (c: string, p: number) => `color-mix(in oklab, ${c} ${p}%, transparent)`;
const HEAD_MASK = "radial-gradient(ellipse 33.6% 40.7% at 50% 54.7%, #000 97%, transparent 100%)";

/** Logo de la ONG; sin logo cargado, su nombre. Nunca un gráfico genérico. `size` en px del alto. */
export function BrandHead({ size = 144 }: { size?: number }) {
  const brand = useBrandIdentity();
  const logo = brand.markUrl ?? brand.wordmarkUrl;
  // El isotipo de The Green God trae el texto en arco arriba: se muestra solo la cabeza (máscara elíptica sobre el PNG de 512×393).
  const headOnly = !!brand.markUrl && /green\s*god/i.test(brand.name);
  const k = size / 144;
  if (logo && headOnly) {
    return (
      <div className="relative" style={{ height: size, width: 160 * k, filter: `drop-shadow(0 8px 26px ${mix(LIME, 38)})` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} alt={brand.name} className="absolute max-w-none" style={{ width: 246 * k, left: -41 * k, top: -26 * k, maskImage: HEAD_MASK, WebkitMaskImage: HEAD_MASK }} />
      </div>
    );
  }
  if (logo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logo} alt={brand.name} className="w-auto max-w-[14rem] object-contain" style={{ maxHeight: size, filter: `drop-shadow(0 8px 24px ${mix(LIME, 35)})` }} />;
  }
  return <span className="line-clamp-2 max-w-[14rem] text-center font-pub-serif text-2xl font-semibold leading-tight">{brand.name}</span>;
}
