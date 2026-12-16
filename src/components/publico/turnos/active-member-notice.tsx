"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { BadgeCheck } from "lucide-react";
import { prefersReducedMotion } from "@/lib/publico/motion";

const noopSubscribe = () => () => {};
const useIsClient = () => useSyncExternalStore(noopSubscribe, () => true, () => false);

/** Aviso central para quien ya es socia/o activo de la ONG y quiso sacar un turno de alta. */
export function ActiveMemberNotice({ nombre, onClose }: { nombre: string; onClose: () => void }) {
  const isClient = useIsClient();
  const reduced = prefersReducedMotion();
  if (!isClient) return null;
  return createPortal(
    <div className="fixed inset-0 z-[130] grid place-items-center p-4">
      <motion.div aria-hidden="true" className="absolute inset-0 bg-pub-night/80 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reduced ? 0 : 0.25 }} onClick={onClose} />
      <motion.div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="socio-activo-t"
        className="relative w-full max-w-md rounded-3xl border border-pub-lime/40 bg-gradient-to-br from-pub-night to-pub-night-2 p-7 text-center shadow-2xl shadow-black/50"
        initial={reduced ? false : { opacity: 0, y: 24, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 24 }}
      >
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-pub-lime text-pub-night">
          <BadgeCheck className="size-8" aria-hidden="true" />
        </span>
        <h2 id="socio-activo-t" className="mt-4 font-pub-serif text-2xl font-semibold text-pub-on-night">
          {nombre ? `Hola ${nombre}!` : "Hola!"}
        </h2>
        <p className="mt-3 text-lg leading-relaxed text-pub-on-night-dim">
          Ya te encontrás con una membresía activa en la ONG! Comunicate con nuestro equipo para cualquier consulta que tengas!
        </p>
        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="mt-6 inline-flex min-h-12 items-center justify-center rounded-full bg-pub-lime px-8 text-base font-bold text-pub-night transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-pub-lime"
        >
          Entendido
        </button>
      </motion.div>
    </div>,
    document.body,
  );
}
