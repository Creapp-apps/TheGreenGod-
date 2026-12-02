import Link from "next/link";
import { FocalImage } from "@/components/publico/landing/focal-image";
import { Reveal } from "@/components/publico/motion/reveal";
import type { SlotConfig } from "@/lib/landing/media";

/** Banda de cierre con foto de fondo y un llamado a la acción grande. */
export function CtaBand({
  cfg,
  title,
  text,
  href,
  label,
  id,
}: {
  cfg: SlotConfig;
  title: string;
  text?: string;
  href: string;
  label: string;
  id?: string;
}) {
  return (
    <section id={id} aria-label={title} className="relative isolate overflow-hidden bg-pub-night py-[16vh] text-pub-on-night">
      <FocalImage src={cfg.src} cfg={cfg} />
      <div className="absolute inset-0 bg-pub-night" style={{ opacity: cfg.overlay }} />
      <div className="absolute inset-0 bg-gradient-to-t from-pub-night via-transparent to-pub-night/70" />
      <Reveal className="relative z-10 mx-auto max-w-4xl px-5 text-center">
        <h2 className="font-pub-serif text-[clamp(38px,6vw,100px)] font-bold leading-[.95] tracking-[-.04em]">{title}</h2>
        {text && <p className="mx-auto mt-5 max-w-xl font-pub-serif text-[clamp(18px,1.6vw,26px)] font-medium tracking-[-.02em] text-pub-on-night/85">{text}</p>}
        <Link
          href={href}
          className="mt-8 inline-flex min-h-14 items-center rounded-xl bg-pub-lime px-9 text-lg font-bold text-pub-night hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
        >
          {label} <span aria-hidden className="ml-3">→</span>
        </Link>
      </Reveal>
    </section>
  );
}
