"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { prefersReducedMotion } from "@/lib/publico/motion";
import { ScrollReveal } from "@/components/publico/landing/scroll-reveal";
import { parseHighlight, tx } from "@/lib/site-copy/copy";
import { DEFAULT_COPY, DEFAULT_FAQ, type FaqItem } from "@/lib/site-copy/schema";

export function Faq({ items: ITEMS = DEFAULT_FAQ }: { items?: FaqItem[] }) {
  const [open, setOpen] = useState<number | null>(0);
  const reduced = prefersReducedMotion();

  return (
    <ScrollReveal className="border-b border-white/20 text-left" y={50} stagger={0.1}>
      {ITEMS.map((item, i) => {
        const isOpen = open === i;
        const panelId = `faq-panel-${i}`;
        return (
          <div key={item.q} data-rv className="group relative border-t border-white/20">
            {/* Filete lima que marca la pregunta abierta */}
            <span aria-hidden className={`absolute inset-y-0 left-0 w-[3px] origin-top bg-pub-lime transition-transform duration-500 ${isOpen ? "scale-y-100" : "scale-y-0"}`} />
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : i)}
              aria-expanded={isOpen}
              aria-controls={panelId}
              className="grid w-full grid-cols-[52px_1fr_auto] items-center gap-3 py-6 pl-3 pr-1 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-pub-lime md:grid-cols-[88px_1fr_auto] md:gap-6 md:py-8 md:pl-6"
            >
              <span aria-hidden className={`font-[family-name:var(--font-oswald)] text-[clamp(26px,3vw,46px)] font-semibold leading-none transition-colors duration-300 ${isOpen ? "text-pub-lime" : "text-pub-on-night/40 group-hover:text-pub-lime"}`}>
                0{i + 1}
              </span>
              <span className={`font-pub-serif text-[clamp(20px,2.3vw,36px)] font-bold leading-[1.05] tracking-[-.03em] transition-colors duration-300 ${isOpen ? "text-pub-on-night" : "text-pub-on-night/85 group-hover:text-pub-lime"}`}>
                {item.q}
              </span>
              <span
                aria-hidden="true"
                className={`flex size-11 shrink-0 items-center justify-center rounded-full border-2 text-2xl leading-none transition-all duration-300 md:size-14 ${isOpen ? "rotate-45 border-pub-lime bg-pub-lime text-pub-night" : "border-white/40 text-pub-on-night group-hover:border-pub-lime group-hover:text-pub-lime"}`}
              >
                +
              </span>
            </button>
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  id={panelId}
                  key="content"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={reduced ? { duration: 0 } : { duration: 0.45, ease: [0.4, 0, 0.2, 1] }}
                  className="overflow-hidden"
                >
                  <p className="max-w-[62ch] pb-8 pl-[67px] pr-4 text-[17px] leading-relaxed text-pub-on-night/80 md:pb-10 md:pl-[112px] md:text-lg">{item.a}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </ScrollReveal>
  );
}

/** Sección completa de preguntas frecuentes: título gigante fijo a la izquierda y acordeón editorial a la derecha. */
export function FaqSection({ id = "faq", copy = DEFAULT_COPY, items }: { id?: string; copy?: Record<string, string>; items?: FaqItem[] }) {
  return (
    <section aria-labelledby={id} className="relative bg-pub-night px-5 py-[14vh] text-pub-on-night sm:px-[4.5vw]">
      <div className="mx-auto grid max-w-[1400px] gap-12 md:grid-cols-[.85fr_1.4fr] md:gap-16">
        <div className="md:sticky md:top-32 md:self-start max-md:text-center">
          <p className="inline-flex h-[22px] items-center rounded-[3px] bg-pub-lime px-2.5 font-mono text-[10.5px] uppercase tracking-[.16em] text-pub-night">{tx(copy, "faq.badge")}</p>
          <h2 id={id} className="mt-5 font-pub-serif text-[clamp(42px,5.6vw,96px)] font-bold leading-[.93] tracking-[-.045em]">
            {parseHighlight(tx(copy, "faq.title")).map((p, i) => (p.hl ? <span key={i} className="text-pub-lime">{p.text}</span> : <span key={i}>{p.text}</span>))}
          </h2>
          <p className="mt-6 max-w-[30ch] font-pub-serif text-[clamp(18px,1.5vw,24px)] font-medium leading-snug tracking-[-.02em] text-pub-on-night/75 max-md:mx-auto">
            {tx(copy, "faq.subtitle")}
          </p>
          <Link
            href="/contacto"
            className="mt-8 inline-flex min-h-12 items-center rounded-xl border-2 border-pub-lime/70 px-6 text-base font-bold text-pub-lime transition hover:bg-pub-lime hover:text-pub-night focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
          >
            {tx(copy, "faq.link")} <span aria-hidden className="ml-2">→</span>
          </Link>
        </div>
        <Faq items={items} />
      </div>
    </section>
  );
}
