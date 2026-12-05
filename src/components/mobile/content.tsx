import Image from "next/image";
import { Play, Star } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Fila de feed: miniatura 50 px, encabezado, hora, texto y divisor con sangría de 66 px. */
export function ContentRow({
  title,
  time,
  children,
  thumb,
}: {
  title: string;
  time: string;
  children: ReactNode;
  thumb?: ReactNode;
}) {
  return (
    <article className="flex gap-4 pt-4 first:pt-0">
      <div className="size-[50px] shrink-0 overflow-hidden rounded-lg bg-m-surface">{thumb}</div>
      <div className="min-w-0 flex-1 border-b border-m-line pb-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="truncate text-base font-semibold">{title}</h3>
          <time className="shrink-0 text-sm text-m-subtle">{time}</time>
        </div>
        <p className="mt-1.5 text-sm leading-snug">{children}</p>
      </div>
    </article>
  );
}

/** Bloque grande: imagen 16:10, título, texto, hora y puntos de carrusel. */
export function ContentBlockLarge({
  title,
  time,
  children,
  image,
  dots,
  activeDot = 0,
}: {
  title: string;
  time: string;
  children: ReactNode;
  image?: ReactNode;
  dots?: number;
  activeDot?: number;
}) {
  return (
    <article>
      <div className="aspect-[343/200] overflow-hidden rounded-xl bg-m-surface">{image}</div>
      <h3 className="mt-3 text-base font-semibold">{title}</h3>
      <p className="mt-1 text-sm leading-snug text-m-ink">{children}</p>
      <div className="mt-1 flex items-center justify-between">
        <time className="text-sm text-m-subtle">{time}</time>
        {dots ? (
          <span aria-hidden className="flex gap-1.5">
            {Array.from({ length: dots }, (_, i) => (
              <i key={i} className={cn("size-2 rounded-full", i === activeDot ? "bg-m-primary" : "bg-m-line")} />
            ))}
          </span>
        ) : null}
      </div>
    </article>
  );
}

/** Tarjeta de producto del carrusel horizontal: 110 px de ancho. */
export function MarketBlock({ name, price, image }: { name: string; price: string; image?: ReactNode }) {
  return (
    <article className="w-[110px] shrink-0">
      <div className="size-[110px] overflow-hidden rounded-xl bg-m-surface">{image}</div>
      <h3 className="mt-2 text-sm leading-snug">{name}</h3>
      <p className="mt-1 text-sm font-semibold">{price}</p>
    </article>
  );
}

/** Carrusel horizontal con scroll-snap que sangra hasta el borde de la pantalla. */
export function HScroll({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-4 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&>*]:snap-start">{children}</div>
  );
}

/** Resultado de búsqueda: una línea con divisor. */
export function ResultRow({ children }: { children: ReactNode }) {
  return <li className="flex min-h-[62px] items-center border-b border-m-line text-base">{children}</li>;
}

/** Fila con punto de color, nombre y dato a la derecha (Expenses, Calendar). `tone` alterna verde claro/oscuro. */
export function StatRow({ label, value, tone = "primary" }: { label: string; value: string; tone?: "primary" | "dark" }) {
  return (
    <li className="flex min-h-[65px] items-center gap-4 border-b border-m-line">
      <span aria-hidden className={cn("size-5 rounded-full", tone === "primary" ? "bg-m-primary" : "bg-m-primary-dark")} />
      <span className="flex-1 text-lg">{label}</span>
      <span className="text-sm">{value}</span>
    </li>
  );
}

/** Mosaico de imágenes con tramas alternadas (1·2, 1, 2·2, 2·1). Cada celda recibe `src` o queda como placeholder. */
export function ImageGrid({ items }: { items: { id: string; src?: string; alt?: string }[] }) {
  const layout = [
    "col-span-2 h-40", "col-span-4 h-40",
    "col-span-6 h-60",
    "col-span-3 h-40", "col-span-3 h-40",
    "col-span-5 h-40", "col-span-1 h-40",
  ];
  return (
    <ul className="grid grid-cols-6 gap-4">
      {items.map((it, i) => (
        <li key={it.id} className={cn("relative overflow-hidden rounded-xl bg-m-surface", layout[i % layout.length])}>
          {it.src ? <Image src={it.src} alt={it.alt ?? ""} fill sizes="(max-width: 430px) 100vw, 430px" className="object-cover" /> : null}
        </li>
      ))}
    </ul>
  );
}

/** Reproductor sobre fondo verde: tarjeta blanca con botón de play. */
export function VideoBlock({ label, onPlay }: { label: string; onPlay?: () => void }) {
  return (
    <div className="grid aspect-[343/253] place-items-center rounded-2xl bg-white">
      <button
        type="button"
        aria-label={label}
        onClick={onPlay}
        className="grid size-[93px] place-items-center rounded-full border-2 border-m-primary-dark bg-m-primary-tint text-m-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-m-primary"
      >
        <Play aria-hidden className="size-9 fill-current" />
      </button>
    </div>
  );
}

/** Estrellas de valoración (Rating). Acento cálido del kit, fuera de la paleta verde a propósito. */
export function RatingStars({ value, max = 5 }: { value: number; max?: number }) {
  return (
    <div role="img" aria-label={`${value} de ${max} estrellas`} className="flex justify-center gap-2">
      {Array.from({ length: max }, (_, i) => (
        <Star key={i} aria-hidden className={cn("size-9", i < value ? "fill-amber-400 text-amber-400" : "text-m-line")} />
      ))}
    </div>
  );
}
