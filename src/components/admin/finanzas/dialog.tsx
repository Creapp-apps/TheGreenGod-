"use client";

import { MotionConfig } from "motion/react";
import { X } from "lucide-react";
import { SlideOverPanel } from "@/components/admin/ui/animated-modal";

// Modal central flotante (criterio global). Los diálogos se montan dentro de <AnimatePresence> para que la salida también se anime.
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <SlideOverPanel label={title} onBackdrop={onClose}>
        <div className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1 transition-colors hover:bg-neutral-100">
              <X className="size-4" />
            </button>
          </div>
          {children}
        </div>
      </SlideOverPanel>
    </MotionConfig>
  );
}

export const inputCls = "h-10 w-full rounded-md border border-neutral-300 px-3 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";
export const labelCls = "mb-1 block text-xs font-medium text-neutral-600";
export const primaryBtn = "h-10 rounded-md bg-neutral-900 px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-50";
