import type { BrandIdentity } from "@/lib/brand/identity";

/** Salida de brandIdentity(): nombre ya saneado y logo validado contra el bucket de la ONG. */
export type BrandLogoProps = Pick<BrandIdentity, "name" | "wordmarkUrl">;

/**
 * Logo de la ONG en las pantallas de acceso. Sin logo cargado se muestra el nombre (nunca el de otra marca).
 * <img> y no next/image: la URL es del Storage público de la ONG y no está en la lista de hosts de imágenes.
 */
export function BrandLogo({ brand }: { brand: BrandLogoProps }) {
  if (brand.wordmarkUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={brand.wordmarkUrl} alt={brand.name} className="h-12 w-auto max-w-[9.5rem] object-contain" />;
  }
  return <span className="line-clamp-2 max-w-[9.5rem] px-1 text-center text-sm font-semibold leading-tight text-pub-ink">{brand.name}</span>;
}
