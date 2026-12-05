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

/**
 * Bloque del logo de las pantallas de acceso. El marco circular (anillo + círculo blanco) es solo para el nombre de
 * respaldo/isotipo; un logo horizontal (wordmark) va sin marco, para que no asome el anillo detrás.
 */
export function BrandLogoFrame({ brand, className = "", style }: { brand: BrandLogoProps; className?: string; style?: React.CSSProperties }) {
  if (brand.wordmarkUrl) {
    return (
      <div style={style} className={`flex h-24 items-center justify-center ${className}`}>
        <BrandLogo brand={brand} />
      </div>
    );
  }
  return (
    <div style={style} className={`relative flex size-24 items-center justify-center rounded-full bg-gradient-to-b from-pub-green-100 to-transparent ${className}`}>
      <div className="flex size-[76px] items-center justify-center rounded-full bg-white shadow-xs ring-1 ring-inset ring-pub-line">
        <BrandLogo brand={brand} />
      </div>
    </div>
  );
}
