"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { AlertTriangle, Check } from "lucide-react";
import { PROGRESS_MESSAGES, type UploadPhase } from "@/lib/brand/upload-flow";

const CYCLE_MS = 1400;
const REDUCED = "(prefers-reduced-motion: reduce)";
const subscribeMotion = (cb: () => void) => {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

/** Modal centrado de progreso al subir un logo. Es un aviso (role=status), no atrapa el foco; el error ofrece "Cerrar". */
export function BrandProgressModal({ phase, message, open, onClose }: { phase: UploadPhase; message?: string; open: boolean; onClose: () => void }) {
  // Por defecto estático (también en el render del servidor): solo se anima si se confirma que no hay reduced-motion.
  const animate = useSyncExternalStore(subscribeMotion, () => !window.matchMedia(REDUCED).matches, () => false);
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!animate || phase !== "preparing") return;
    const t = setInterval(() => setI((n) => (n + 1) % PROGRESS_MESSAGES.preparing.length), CYCLE_MS);
    return () => clearInterval(t);
  }, [animate, phase]);

  const error = phase === "error";
  const text = error ? (message ?? "No pudimos subir el logo. Probá de nuevo.") : phase === "preparing" ? PROGRESS_MESSAGES.preparing[animate ? i : 0] : PROGRESS_MESSAGES[phase][0];

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-sm transition-opacity duration-200 motion-reduce:transition-none animate-in fade-in motion-reduce:animate-none ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
    >
      <div className="flex w-full max-w-xs flex-col items-center gap-4 rounded-xl bg-white p-6 text-center shadow-xl">
        <div className="flex size-14 items-center justify-center" aria-hidden>
          {error ? (
            <AlertTriangle className="size-9 text-red-600" />
          ) : phase === "done" ? (
            <Check className="size-9 text-pub-green-600 animate-in zoom-in-50 motion-reduce:animate-none" />
          ) : (
            <span className="size-12 rounded-full border-4 border-pub-green-100 border-t-pub-green-600 animate-spin motion-reduce:animate-none motion-reduce:border-t-pub-green-100 motion-reduce:border-pub-green-600" />
          )}
        </div>
        <p role={error ? "alert" : "status"} aria-live={error ? "assertive" : "polite"} className={`text-sm font-medium ${error ? "text-red-700" : "text-neutral-800"}`}>
          {text}
        </p>
        {error && (
          <button
            type="button"
            autoFocus
            onClick={onClose}
            className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600"
          >
            Cerrar
          </button>
        )}
      </div>
    </div>
  );
}
