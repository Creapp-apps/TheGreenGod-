"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { prefersReducedMotion } from "@/lib/publico/motion";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Mensaje principal, ej. "¡Ajustes de la ONG guardados!". */
  message: string;
  title?: string;
  /** Se cierra solo a los N ms (default 2600). 0 = no se cierra solo. */
  duration?: number;
};

const noopSubscribe = () => () => {};
const useIsClient = () => useSyncExternalStore(noopSubscribe, () => true, () => false);

// Splash de éxito: toast modal centrado con tilde animado. Se cierra solo,
// con clic afuera, Escape o el botón.
export function SuccessModal({ open, onClose, message, title = "¡Éxito!", duration = 2600 }: Props) {
  const isClient = useIsClient();
  const reduced = prefersReducedMotion();

  useEffect(() => {
    if (!open) return;
    const t = duration > 0 ? setTimeout(onClose, duration) : undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      if (t) clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, duration, onClose]);

  if (!isClient) return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="success-backdrop"
          className="fixed inset-0 z-[120] flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
        >
          <div aria-hidden="true" className="absolute inset-0 bg-pub-night/55 backdrop-blur-sm" />
          <motion.div
            role="status"
            aria-live="polite"
            onClick={(e) => e.stopPropagation()}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.96 }}
            transition={reduced ? { duration: 0.15 } : { type: "spring", stiffness: 320, damping: 24 }}
            className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-pub-line bg-white px-8 pt-9 pb-7 text-center shadow-[0_30px_80px_-20px_rgba(15,42,30,0.55)]"
          >
            <div className="relative mx-auto flex size-20 items-center justify-center">
              {!reduced && (
                <motion.span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-pub-green-600/25"
                  initial={{ scale: 0.6, opacity: 0.9 }}
                  animate={{ scale: 1.7, opacity: 0 }}
                  transition={{ duration: 1.1, ease: "easeOut", delay: 0.15 }}
                />
              )}
              <motion.span
                className="relative flex size-20 items-center justify-center rounded-full bg-pub-green-700 shadow-lg shadow-pub-green-700/30"
                initial={reduced ? false : { scale: 0.4 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", stiffness: 380, damping: 16, delay: 0.05 }}
              >
                <svg viewBox="0 0 24 24" className="size-10" fill="none" aria-hidden="true">
                  <motion.path
                    d="M5 12.5l4.5 4.5L19 7.5"
                    stroke="white"
                    strokeWidth={2.6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={reduced ? false : { pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.45, ease: "easeOut", delay: 0.25 }}
                  />
                </svg>
              </motion.span>
            </div>

            <h2 className="mt-5 font-(family-name:--font-pub-serif) text-2xl font-semibold text-pub-ink">{title}</h2>
            <p className="mt-1.5 text-base text-pub-muted">{message}</p>

            <button
              type="button"
              onClick={onClose}
              className="mt-6 rounded-full bg-pub-mist px-5 py-2 text-sm font-medium text-pub-green-800 transition hover:bg-pub-green-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-600"
            >
              Aceptar
            </button>

            {duration > 0 && !reduced && (
              <motion.span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-1 origin-left bg-pub-green-600/70"
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: duration / 1000, ease: "linear" }}
              />
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
