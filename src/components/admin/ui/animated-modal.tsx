"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

/**
 * Modal que entra deslizándose desde abajo hasta el centro (con fade del fondo) y sale igual.
 * `children` recibe `requestClose`: usalo para cerrar con animación; `onClose` se llama al terminar la salida.
 */
export function AnimatedModal({
  onClose,
  label,
  maxWidth = "max-w-lg",
  busy = false,
  children,
}: {
  onClose: () => void;
  label: string;
  maxWidth?: string;
  busy?: boolean;
  children: (requestClose: () => void) => ReactNode;
}) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(true);
  const requestClose = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Un desplegable abierto (selector, calendario) usa Escape para cerrarse a sí mismo.
      if (e.key === "Escape" && !busy && !document.querySelector('[role="listbox"]')) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy]);

  const y = reduce ? 0 : 36;
  return (
    <AnimatePresence onExitComplete={onClose}>
      {open && (
        <motion.div
          key="backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={label}
          className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/45 p-4 sm:items-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          onClick={(e) => e.target === e.currentTarget && !busy && setOpen(false)}
        >
          <motion.div
            className={`w-full ${maxWidth} rounded-xl bg-white shadow-2xl`}
            initial={{ opacity: 0, y, scale: reduce ? 1 : 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: reduce ? 0 : 20, scale: reduce ? 1 : 0.98 }}
            transition={{ type: "spring", stiffness: 380, damping: 34, mass: 0.9 }}
          >
            {children(requestClose)}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
