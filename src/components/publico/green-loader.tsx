"use client";

import { useBrandIdentity } from "@/components/brand/brand-identity";
import { BrandGlyph } from "@/components/brand/fallback-mark";
import { motion, useReducedMotion } from "motion/react";

/** Loader de marca: logo sobre disco oscuro con arco lima orbitando y pulso de luz. */
export function GreenLoader({ label = "Buscando horarios" }: { label?: string }) {
  const reduce = useReducedMotion();
  const brand = useBrandIdentity();
  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center gap-4 py-8">
      <div className="relative size-24">
        <motion.span
          aria-hidden
          className="absolute -inset-3 rounded-full bg-pub-lime/30 blur-xl"
          animate={reduce ? undefined : { scale: [0.9, 1.15, 0.9], opacity: [0.5, 0.9, 0.5] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.span
          aria-hidden
          className="absolute inset-0 rounded-full border-[3px] border-pub-green-100 border-t-pub-green-600 border-r-pub-lime"
          animate={reduce ? undefined : { rotate: 360 }}
          transition={{ duration: 1.4, repeat: Infinity, ease: "linear" }}
        />
        <span className="absolute inset-[7px] flex items-center justify-center rounded-full bg-pub-night">
          <motion.span
            animate={reduce ? undefined : { scale: [1, 1.07, 1] }}
            transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
          >
            <BrandGlyph name={brand.name} url={brand.markUrl} className="size-12" />
          </motion.span>
        </span>
      </div>
      <p className="flex items-baseline gap-0.5 font-pub-serif text-base text-pub-green-800">
        {label}
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            aria-hidden
            animate={reduce ? undefined : { opacity: [0.2, 1, 0.2], y: [0, -2, 0] }}
            transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.18 }}
          >
            .
          </motion.span>
        ))}
      </p>
    </div>
  );
}
