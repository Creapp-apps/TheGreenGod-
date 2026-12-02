"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { FocalImage } from "@/components/publico/landing/focal-image";
import type { SlotConfig } from "@/lib/landing/media";

type Props = {
  /** Foto de fondo (slot editable desde el admin). */
  cfg: SlotConfig;
  eyebrow: string;
  /** Título: en `display` es el gigante condensado; en `statement` una frase en sans pesada. */
  title: string;
  variant?: "display" | "statement";
  lead?: React.ReactNode;
  /** Contenido bajo el texto (botones, sellos…). */
  children?: React.ReactNode;
  /** Columna derecha (por ejemplo el panel de asociación). */
  aside?: React.ReactNode;
  /** Altura mínima del hero. */
  tall?: boolean;
  /** Título gigante más chico, para frases largas. */
  compact?: boolean;
  as?: "h1" | "p";
};

/**
 * Portada de las páginas internas, con el mismo lenguaje que la home: foto de fondo como textura
 * (overlay verde), título enorme que sube desde una máscara y se desenfoca al seguir bajando,
 * y una niebla verde que lo funde con el contenido.
 */
export function PageHero({ cfg, eyebrow, title, variant = "display", lead, children, aside, tall = false, compact = false }: Props) {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    gsap.registerPlugin(ScrollTrigger);
    const q = gsap.utils.selector(el);
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const st = { trigger: el, start: "top top", end: "bottom top", scrub: 0.6 };
      gsap.to(q("[data-ph-photo]"), { scale: 1.18, yPercent: 8, ease: "none", scrollTrigger: st });
      gsap.to(q("[data-ph-title]"), { yPercent: -14, opacity: 0.1, filter: "blur(14px)", ease: "power1.in", scrollTrigger: { ...st, end: "bottom 30%" } });
      gsap.to(q("[data-ph-rest]"), { y: -40, opacity: 0, ease: "power1.in", scrollTrigger: { ...st, end: "bottom 45%" } });
    });
    return () => mm.revert();
  }, []);

  const display = variant === "display";
  return (
    <section
      ref={root}
      className={`relative isolate overflow-hidden bg-pub-night text-pub-on-night ${tall ? "min-h-[88dvh]" : "min-h-[74dvh]"} flex items-end`}
    >
      <div data-ph-photo className="absolute inset-0">
        <FocalImage src={cfg.src} cfg={cfg} priority />
      </div>
      <div className="absolute inset-0 bg-pub-night" style={{ opacity: cfg.overlay }} />
      <div className="absolute inset-0 bg-gradient-to-b from-pub-night/55 via-transparent to-pub-night" />

      <div className="relative z-10 mx-auto w-full max-w-[1400px] px-5 pb-[9vh] pt-[24vh] sm:px-[4.5vw]">
        <div className={aside ? "grid items-end gap-10 md:grid-cols-[1.2fr_1fr] md:gap-14" : ""}>
          <div className="max-md:text-center">
            <p data-ph-rest className="ph-anim inline-flex h-[22px] items-center rounded-[3px] bg-pub-lime px-2.5 font-mono text-[10.5px] uppercase tracking-[.16em] text-pub-night" style={{ animation: "ph-fade .8s .1s both" }}>
              {eyebrow}
            </p>
            <h1
              data-ph-title
              className={
                display
                  ? `mt-5 overflow-hidden pb-[.06em] font-[family-name:var(--font-oswald)] ${compact ? "text-[clamp(48px,8.6vw,150px)]" : "text-[clamp(60px,13vw,230px)]"} font-semibold uppercase leading-[.86] tracking-[-.005em] will-change-transform`
                  : "mt-5 font-pub-serif text-[clamp(36px,5.2vw,84px)] font-bold leading-[.98] tracking-[-.04em] will-change-transform"
              }
            >
              <span className="ph-anim inline-block" style={{ animation: "ph-rise 1.1s cubic-bezier(.2,.8,.2,1) both" }}>
                {title}
              </span>
            </h1>
            <div data-ph-rest>
              {lead && (
                <div className="ph-anim mt-6 max-w-[52ch] font-pub-serif text-[clamp(18px,1.55vw,26px)] font-medium leading-[1.25] tracking-[-.02em] text-pub-on-night/90 max-md:mx-auto" style={{ animation: "ph-fade .9s .35s both" }}>
                  {lead}
                </div>
              )}
              {children && (
                <div className="ph-anim mt-8" style={{ animation: "ph-fade .9s .5s both" }}>
                  {children}
                </div>
              )}
            </div>
          </div>
          {aside && (
            <div data-ph-rest className="ph-anim" style={{ animation: "ph-fade .9s .55s both" }}>
              {aside}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
