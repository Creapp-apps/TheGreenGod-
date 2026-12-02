import Link from "next/link";
import { Reveal } from "@/components/publico/motion/reveal";
import { FocalImage } from "@/components/publico/landing/focal-image";
import type { SlotConfig } from "@/lib/landing/media";

// Cierre de la portada: "Sos parte." sobre la foto del slot "outro" como textura de fondo.
export function LandingOutro({ cfg }: { cfg: SlotConfig }) {
  return (
    <section aria-labelledby="sos-parte" className="relative h-[80dvh] min-h-[520px] overflow-hidden bg-pub-night text-pub-on-night">
      <FocalImage src={cfg.src} cfg={cfg} />
      <div className="absolute inset-0 bg-pub-night" style={{ opacity: cfg.overlay }} />
      <div className="absolute inset-0 bg-gradient-to-t from-pub-night via-transparent to-pub-night/60" />
      <Reveal className="relative z-10 flex h-full flex-col items-center justify-end px-5 pb-[9vh] text-center">
        <h2 id="sos-parte" className="font-[family-name:var(--font-oswald)] text-[clamp(56px,14vw,230px)] font-semibold uppercase leading-[.85]">
          Sos parte.
        </h2>
        <p className="mt-4 font-pub-serif text-[clamp(20px,1.8vw,30px)] font-medium tracking-[-.02em]">
          Cultivo, aceites y comunidad, con respaldo legal.
        </p>
        <Link
          href="/asociarme"
          className="mt-7 inline-flex min-h-12 items-center rounded-sm bg-pub-lime px-7 text-base font-semibold text-pub-night hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
        >
          Quiero asociarme
        </Link>
      </Reveal>
    </section>
  );
}
