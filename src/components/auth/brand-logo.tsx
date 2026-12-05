import type { Branding } from "@/lib/brand/branding";

export type BrandLogoProps = Pick<Branding, "displayName" | "logoWordmarkUrl">;

/**
 * Logo de la ONG en las pantallas de acceso. Sin logo cargado se muestra el nombre (nunca el de otra marca).
 * <img> y no next/image: la URL es del Storage público de la ONG y no está en la lista de hosts de imágenes.
 */
export function BrandLogo({ brand }: { brand: BrandLogoProps }) {
  if (brand.logoWordmarkUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={brand.logoWordmarkUrl} alt={brand.displayName} className="h-12 w-auto max-w-[9.5rem] object-contain" />;
  }
  return <span className="line-clamp-2 max-w-[9.5rem] px-1 text-center text-sm font-semibold leading-tight text-pub-ink">{brand.displayName}</span>;
}
