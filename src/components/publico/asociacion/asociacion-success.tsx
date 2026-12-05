"use client";

import { useBrandIdentity } from "@/components/brand/brand-identity";
import { BrandGlyph } from "@/components/brand/fallback-mark";
import { motion } from "motion/react";
import { Check } from "lucide-react";
import { prefersReducedMotion } from "@/lib/publico/motion";

// Cierre de éxito del wizard: el logo entra con un pop (spring) + glow pulsante
// y un badge de check. Respeta prefers-reduced-motion.
export function AsociacionSuccess({
  title = "¡Perfecto!",
  message = "En breve nos estaremos comunicando con vos.",
  note,
  tone = "dark",
  cta,
}: {
  title?: string;
  message?: string;
  note?: string;
  /** "light": sobre fondo blanco (toast / página de turnos). */
  tone?: "dark" | "light";
  /** Botón de acción opcional (p. ej. volver al chat de WhatsApp). */
  cta?: { label: string; href: string };
} = {}) {
  const brand = useBrandIdentity();
  const light = tone === "light";
  const reduced = prefersReducedMotion();

  return (
    <div role="status" className="flex flex-col items-center gap-5 py-8 text-center">
      <motion.div
        initial={reduced ? false : { scale: 0.5, opacity: 0, rotate: -8 }}
        animate={{ scale: 1, opacity: 1, rotate: 0 }}
        transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 180, damping: 13 }}
        className="relative"
      >
        <motion.div
          aria-hidden="true"
          className={`absolute -inset-6 -z-10 rounded-full blur-3xl ${
            light ? "bg-pub-green-600/35" : "bg-pub-lime/25"
          }`}
          animate={reduced ? undefined : { scale: [1, 1.15, 1], opacity: [0.6, 0.95, 0.6] }}
          transition={reduced ? undefined : { duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
        />
        <BrandGlyph name={brand.name} url={brand.markUrl} className="size-36" />
        <motion.span
          initial={reduced ? false : { scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={reduced ? { duration: 0 } : { delay: 0.45, type: "spring", stiffness: 300, damping: 15 }}
          className={`absolute -bottom-1 right-2 flex size-10 items-center justify-center rounded-full border-4 ${light ? "border-white bg-pub-green-700 text-white" : "border-pub-night bg-pub-lime text-pub-night"}`}
        >
          <Check className="size-5" strokeWidth={3} aria-hidden="true" />
        </motion.span>
      </motion.div>

      <motion.div
        initial={reduced ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduced ? { duration: 0 } : { delay: 0.35, duration: 0.4 }}
      >
        <p
          className={`text-xs font-semibold uppercase tracking-[0.25em] ${light ? "text-pub-green-700" : "text-pub-lime"}`}
        >
          ¡Éxito!
        </p>
        <h3
          className={`mt-2 font-pub-serif text-2xl font-semibold ${light ? "text-pub-ink" : "text-pub-on-night"}`}
        >
          {title}
        </h3>
        <p className={`mt-2 ${light ? "text-pub-muted" : "text-pub-on-night-dim"}`}>{message}</p>
        {note && (
          <p
            className={`mx-auto mt-3 max-w-xs text-sm ${light ? "text-pub-muted" : "text-pub-on-night-dim/80"}`}
          >
            {note}
          </p>
        )}
        {cta && (
          <a
            href={cta.href}
            rel="noopener"
            className={`mt-6 inline-flex min-h-11 items-center justify-center rounded-md px-6 text-base font-semibold hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 ${
              light
                ? "bg-pub-green-700 text-white focus-visible:outline-pub-green-700"
                : "bg-pub-lime text-pub-night focus-visible:outline-pub-lime"
            }`}
          >
            {cta.label}
          </a>
        )}
      </motion.div>
    </div>
  );
}
