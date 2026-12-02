"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { FocalImage } from "@/components/publico/landing/focal-image";
import type { SlotConfig } from "@/lib/landing/media";

const ALCANCE = [
  { t: "Cultivo", d: "Hasta 9 plantas, según lo autorizado." },
  { t: "Aceites", d: "Elaboración para uso medicinal propio." },
  { t: "Traslado", d: "Constancia para circular con tu medicación." },
  { t: "Vigencia", d: "La autorización dura 3 años." },
];
const TITLE = "Qué permite la autorización".split(" ");

// "Qué permite la autorización" sobre foto de fondo (slot "authz"): el título se revela palabra
// por palabra, la foto se desplaza con parallax y las tarjetas entran una a una al ritmo del scroll.
export function LandingAlcance({ cfg }: { cfg: SlotConfig }) {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    gsap.registerPlugin(ScrollTrigger);
    const q = gsap.utils.selector(el);
    const mm = gsap.matchMedia();

    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.fromTo(
        q("[data-bg]"),
        { yPercent: -8, scale: 1.12 },
        { yPercent: 8, scale: 1.12, ease: "none", scrollTrigger: { trigger: el, start: "top bottom", end: "bottom top", scrub: true } },
      );
      gsap.fromTo(
        q("[data-tw]"),
        { yPercent: 110, opacity: 0 },
        {
          yPercent: 0,
          opacity: 1,
          stagger: 0.12,
          ease: "power3.out",
          scrollTrigger: { trigger: q("[data-title]")[0], start: "top 88%", end: "top 45%", scrub: 0.6 },
        },
      );
      gsap.fromTo(
        q("[data-card]"),
        { y: 140, opacity: 0, scale: 0.92, rotate: (i: number) => (i % 2 ? 3 : -3) },
        {
          y: 0,
          opacity: 1,
          scale: 1,
          rotate: 0,
          stagger: 0.18,
          ease: "power3.out",
          scrollTrigger: { trigger: q("[data-cards]")[0], start: "top 92%", end: "top 38%", scrub: 0.8 },
        },
      );
      gsap.fromTo(
        q("[data-num]"),
        { opacity: 0.1, x: -20 },
        {
          opacity: 1,
          x: 0,
          stagger: 0.18,
          ease: "none",
          scrollTrigger: { trigger: q("[data-cards]")[0], start: "top 80%", end: "top 25%", scrub: true },
        },
      );
    });
    return () => mm.revert();
  }, []);

  return (
    <section ref={root} aria-labelledby="alcance-t" className="relative isolate overflow-hidden bg-pub-night-2 py-[14vh] text-pub-on-night">
      <div data-bg className="absolute inset-0">
        <FocalImage src={cfg.src} cfg={cfg} />
      </div>
      <div className="absolute inset-0 bg-pub-night" style={{ opacity: cfg.overlay }} />
      <div className="relative mx-auto max-w-[1400px] px-5 sm:px-[4.5vw]">
        <h2 id="alcance-t" data-title className="font-pub-serif text-[clamp(34px,5vw,84px)] font-bold leading-[.98] tracking-[-.04em] text-pub-on-night max-sm:text-center">
          {TITLE.map((w, i) => (
            <span key={i} className="mr-[.22em] inline-block overflow-hidden pb-[.08em] align-bottom">
              <span data-tw className="inline-block">{w}</span>
            </span>
          ))}
        </h2>
        <dl data-cards className="mt-12 grid gap-y-10 sm:grid-cols-2 md:mt-16 lg:grid-cols-4 lg:gap-y-0">
          {ALCANCE.map((a, i) => (
            <div
              key={a.t}
              data-card
              className="group border-t-2 border-pub-lime pt-5 sm:pr-8 lg:[&:not(:first-child)]:border-l lg:[&:not(:first-child)]:border-l-white/20 lg:[&:not(:first-child)]:pl-8"
            >
              <span data-num aria-hidden className="block font-[family-name:var(--font-oswald)] text-[clamp(56px,7vw,120px)] font-semibold leading-[.8] text-pub-lime transition-transform duration-300 group-hover:translate-x-1">
                0{i + 1}
              </span>
              <dt className="mt-4 font-[family-name:var(--font-oswald)] text-[clamp(26px,2.6vw,44px)] font-semibold uppercase leading-none">{a.t}</dt>
              <dd className="mt-2 max-w-[30ch] leading-relaxed text-pub-on-night/80">{a.d}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
