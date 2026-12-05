import { cn } from "@/lib/utils";

/** Isotipo neutro para ONG sin logo: la inicial del nombre en un círculo. Decorativo (el nombre va al lado o en aria-label). */
export function FallbackMark({ name, className }: { name: string; className?: string }) {
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? "•";
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex size-full select-none items-center justify-center rounded-full bg-pub-green-600 font-pub-serif font-semibold leading-none text-white", className)}
    >
      {initial}
    </span>
  );
}

/** Logo (isotipo) de la ONG, o FallbackMark si no cargó uno. <img>: la URL es del Storage público, fuera de los hosts de next/image. */
export function BrandGlyph({ name, url, className }: { name: string; url: string | null; className?: string }) {
  if (!url) return <FallbackMark name={name} className={className} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" className={cn("object-contain", className)} />;
}
