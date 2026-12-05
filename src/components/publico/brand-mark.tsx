import { cn } from "@/lib/utils";
import { FallbackMark } from "@/components/brand/fallback-mark";

type Props = {
  className?: string;
  /** Nombre de la ONG (de getBranding, ya saneado). */
  name: string;
  /** Logo de la ONG; sin logo se muestra el isotipo neutro. */
  logoUrl: string | null;
};

// Logo de la ONG del pedido. <img>: la URL es del Storage público de la ONG, fuera de los hosts de next/image.
export function BrandMark({ className, name, logoUrl }: Props) {
  if (!logoUrl) return <FallbackMark name={name} className={cn("size-10", className)} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={logoUrl} alt={name} className={cn("h-10 w-auto", className)} />;
}
