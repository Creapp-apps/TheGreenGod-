"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, XCircle } from "lucide-react";
import { prefersReducedMotion } from "@/lib/publico/motion";

type Props = {
  open: boolean;
  onClose: () => void;
  message: string;
  title?: string;
  /** Lista de puntos (p. ej. los datos que faltan). */
  items?: string[];
  /** «warning» para algo que se puede resolver; «error» para una falla. */
  tone?: "warning" | "error";
};

const noopSubscribe = () => () => {};
const useIsClient = () => useSyncExternalStore(noopSubscribe, () => true, () => false);

// Aviso modal centrado, hermano de SuccessModal: entra deslizando con resorte. No se cierra solo (hay que leerlo).
export function AlertModal({ open, onClose, message, title, items, tone = "warning" }: Props) {
  const isClient = useIsClient();
  const reduced = prefersReducedMotion();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!isClient) return null;
  const isError = tone === "error";
  const Icon = isError ? XCircle : AlertTriangle;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div key="alert-backdrop" className="fixed inset-0 z-[120] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={onClose}>
          <div aria-hidden="true" className="absolute inset-0 bg-pub-night/55 backdrop-blur-sm" />
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-label={title ?? (isError ? "Error" : "Atención")}
            onClick={(e) => e.stopPropagation()}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 40, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 }}
            transition={reduced ? { duration: 0.15 } : { type: "spring", stiffness: 320, damping: 26 }}
            className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-pub-line bg-white px-7 pt-8 pb-6 text-center shadow-[0_30px_80px_-20px_rgba(15,42,30,0.55)]"
          >
            <motion.span
              className={`mx-auto flex size-16 items-center justify-center rounded-full ${isError ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}
              initial={reduced ? false : { scale: 0.5, rotate: -12 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 380, damping: 16, delay: 0.05 }}
            >
              <Icon className="size-8" aria-hidden />
            </motion.span>
            <h2 className="mt-4 text-lg font-semibold text-neutral-900">{title ?? (isError ? "No se pudo completar" : "Falta información")}</h2>
            <p className="mt-1 text-sm text-neutral-600">{message}</p>
            {items && items.length > 0 && (
              <ul className="mt-3 flex flex-wrap justify-center gap-1.5">
                {items.map((it) => (
                  <li key={it} className={`rounded-full px-2.5 py-1 text-xs font-medium ${isError ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>{it}</li>
                ))}
              </ul>
            )}
            <button type="button" onClick={onClose} autoFocus className="mt-6 w-full rounded-xl bg-pub-green-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-pub-green-600">Entendido</button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
