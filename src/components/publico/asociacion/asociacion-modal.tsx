"use client";

import { useEffect } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { prefersReducedMotion } from "@/lib/publico/motion";
import { ReprocannGate } from "./reprocann-gate";

type Props = {
  open: boolean;
  onClose: () => void;
  initialChoice?: "si" | null;
};

// Modal central del wizard de asociación: oscurece + blurrea el fondo y entra
// con slide-in suave. Cierra con Escape o la X (no con clic afuera, para no perder el formulario).
export function AsociacionModal({ open, onClose, initialChoice = null }: Props) {
  const reduced = prefersReducedMotion();

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.body.setAttribute("data-overlay", "");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.body.removeAttribute("data-overlay");
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="backdrop"
          className="fixed inset-0 z-[90] flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
        >
          <div className="absolute inset-0 bg-pub-night/70 backdrop-blur-md" aria-hidden="true" />
          <motion.div
            key="panel"
            role="dialog"
            aria-modal="true"
            aria-label="Asociarme al club"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.97 }}
            transition={reduced ? { duration: 0.15 } : { duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-pub-line-dark bg-gradient-to-br from-pub-night to-pub-night-2 p-6 shadow-2xl shadow-black/50 sm:p-8"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="absolute right-4 top-4 z-10 rounded-md p-1 text-pub-on-night-dim transition hover:text-pub-on-night focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
            >
              <X className="size-5" />
            </button>
            <ReprocannGate initial={initialChoice} onClose={onClose} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
