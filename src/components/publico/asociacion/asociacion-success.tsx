"use client";

import Image from "next/image";
import { motion } from "motion/react";
import { Check } from "lucide-react";
import { prefersReducedMotion } from "@/lib/publico/motion";

// Cierre de éxito del wizard: el logo entra con un pop (spring) + glow pulsante
// y un badge de check. Respeta prefers-reduced-motion.
export function AsociacionSuccess() {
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
          className="absolute inset-0 -z-10 rounded-full bg-pub-lime/25 blur-2xl"
          animate={reduced ? undefined : { scale: [1, 1.15, 1], opacity: [0.6, 0.95, 0.6] }}
          transition={reduced ? undefined : { duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
        />
        <Image
          src="/logo-greengod.png"
          alt="The Green God"
          width={1064}
          height={1091}
          className="h-36 w-auto"
        />
        <motion.span
          initial={reduced ? false : { scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={reduced ? { duration: 0 } : { delay: 0.45, type: "spring", stiffness: 300, damping: 15 }}
          className="absolute -bottom-1 right-2 flex size-10 items-center justify-center rounded-full border-4 border-pub-night bg-pub-lime text-pub-night"
        >
          <Check className="size-5" strokeWidth={3} aria-hidden="true" />
        </motion.span>
      </motion.div>

      <motion.div
        initial={reduced ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduced ? { duration: 0 } : { delay: 0.35, duration: 0.4 }}
      >
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-pub-lime">¡Éxito!</p>
        <h3 className="mt-2 font-pub-serif text-2xl font-semibold text-pub-on-night">¡Perfecto!</h3>
        <p className="mt-2 text-pub-on-night-dim">En breve nos estaremos comunicando con vos.</p>
      </motion.div>
    </div>
  );
}
