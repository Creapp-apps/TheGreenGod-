"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, MotionConfig, motion } from "motion/react";

const noopSubscribe = () => () => {};

/**
 * Modal central: el fondo se oscurece y la tarjeta entra deslizándose suave desde abajo.
 * `children` recibe `requestClose` (cierra con animación; si se le pasa una función, la corre al terminar la salida).
 * Se cierra con clic afuera o Escape, salvo mientras `busy`.
 */
export function CenterModal({
  open,
  label,
  busy = false,
  maxWidth = "max-w-md",
  onClose,
  children,
}: {
  open: boolean;
  label: string;
  busy?: boolean;
  maxWidth?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  if (!isClient) return null;

  return createPortal(
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
            <motion.div
              aria-hidden="true"
              className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              onClick={() => !busy && onClose()}
            />
            <motion.div
              role="alertdialog"
              aria-modal="true"
              aria-label={label}
              className={`relative w-full ${maxWidth} rounded-2xl bg-white p-6 shadow-2xl`}
              initial={{ opacity: 0, y: 56, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 32, scale: 0.98 }}
              transition={{ type: "tween", duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
            >
              {children}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </MotionConfig>,
    document.body,
  );
}
