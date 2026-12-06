"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Loader2 } from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";

const noopSubscribe = () => () => {};
const useIsClient = () => useSyncExternalStore(noopSubscribe, () => true, () => false);

/**
 * Confirmación destructiva: modal centrado que entra deslizándose suave desde abajo.
 * Se cierra con "Cancelar", clic afuera o Escape (no mientras `pending`).
 */
export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = "Sí, eliminar",
  cancelLabel = "Cancelar",
  pending = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  pending?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const isClient = useIsClient();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, pending, onClose]);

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
              onClick={() => !pending && onClose()}
            />
            <motion.div
              role="alertdialog"
              aria-modal="true"
              aria-label={title}
              className="relative w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl"
              initial={{ opacity: 0, y: 56 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 32 }}
              transition={{ type: "tween", duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
            >
              <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-red-50 text-red-700">
                <AlertTriangle className="size-6" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-lg font-semibold text-neutral-900">{title}</h2>
              <p className="mt-1.5 text-sm text-neutral-600">{message}</p>
              <div className="mt-6 flex gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={onClose}
                  className="flex-1 rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50"
                >
                  {cancelLabel}
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={onConfirm}
                  className="flex flex-1 items-center justify-center gap-2 rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-70"
                >
                  {pending && <Loader2 className="size-4 animate-spin" />}
                  {confirmLabel}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </MotionConfig>,
    document.body,
  );
}
