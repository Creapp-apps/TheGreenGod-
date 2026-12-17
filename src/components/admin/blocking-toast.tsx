"use client";

// Aviso central bloqueante: mientras dura un proceso que no se puede interrumpir (por ejemplo, la lectura de documentos con IA)
// tapa la pantalla con un velo y no deja tocar nada de atrás. Entra deslizándose desde abajo y sale al terminar el proceso.

import { useEffect, useId } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Loader2 } from "lucide-react";

export function BlockingToast({ open, title, hint }: { open: boolean; title: string; hint?: string }) {
  const id = useId();
  // Mientras está abierto, la página de atrás no se scrollea.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[110] grid place-items-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          <div aria-hidden className="absolute inset-0 bg-neutral-950/50 backdrop-blur-[2px]" />
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-busy="true"
            aria-labelledby={id}
            className="relative flex w-full max-w-sm flex-col items-center gap-3 rounded-2xl bg-white p-6 text-center shadow-2xl"
            initial={{ opacity: 0, y: 48, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
          >
            <Loader2 className="size-8 animate-spin text-emerald-600" aria-hidden />
            <p id={id} className="text-base font-semibold text-neutral-900">{title}</p>
            {hint && <p className="text-sm text-neutral-500">{hint}</p>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
