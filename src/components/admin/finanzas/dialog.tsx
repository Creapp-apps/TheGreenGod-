"use client";

import { MotionConfig, motion } from "motion/react";
import { X } from "lucide-react";

// Entra deslizándose y con fade; sale igual. Los diálogos se montan dentro de <AnimatePresence>
// para que la salida también se anime. Con "reducir movimiento" queda solo el fade.
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <motion.div
          className="my-auto w-full max-w-md rounded-lg bg-white p-6 shadow-xl"
          initial={{ opacity: 0, y: 28, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.98 }}
          transition={{ type: "spring", stiffness: 420, damping: 36, mass: 0.9 }}
        >
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1 transition-colors hover:bg-neutral-100">
              <X className="size-4" />
            </button>
          </div>
          {children}
        </motion.div>
      </motion.div>
    </MotionConfig>
  );
}

export const inputCls = "h-10 w-full rounded-md border border-neutral-300 px-3 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";
export const labelCls = "mb-1 block text-xs font-medium text-neutral-600";
export const primaryBtn = "h-10 rounded-md bg-neutral-900 px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-50";
