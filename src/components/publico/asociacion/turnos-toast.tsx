"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { GreenLoader } from "@/components/publico/green-loader";
import { getPublicBookingSetup } from "@/app/(public)/actions";
import type { BookingDoctor } from "@/components/publico/booking-flow";
import { LinkCodeGate } from "@/components/publico/turnos/link-code-gate";
import { prefersReducedMotion } from "@/lib/publico/motion";

type Setup = { doctors: BookingDoctor[]; tz: string };

/**
 * Toast flotante con slide-in lateral: elegir profesional y horario sin salir de la
 * página. Vive en un portal (el modal padre usa transform y rompería `fixed`).
 */
export function TurnosToast({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  /** Tras reservar con éxito (después de la animación). */
  onDone: () => void;
}) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const reduced = prefersReducedMotion();

  useEffect(() => {
    if (!open || setup) return;
    let alive = true;
    getPublicBookingSetup()
      .then((s) => alive && setSetup(s))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [open, setup, attempt]);

  // Escape cierra solo el toast (captura en window: el modal padre no lo ve).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.aside
          key="turnos-toast"
          role="dialog"
          aria-label="Reservar consulta médica"
          initial={reduced ? { opacity: 0 } : { x: "110%", opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={reduced ? { opacity: 0 } : { x: "110%", opacity: 0 }}
          transition={reduced ? { duration: 0.15 } : { type: "spring", stiffness: 260, damping: 30 }}
          className="fixed inset-y-3 right-3 z-[100] flex w-[calc(100vw-1.5rem)] max-w-md flex-col overflow-hidden rounded-3xl border border-pub-line bg-white shadow-2xl shadow-black/40 pub-dark"
        >
          <header className="flex items-start justify-between gap-3 border-b border-pub-line bg-pub-mist px-5 py-4">
            <div className="max-md:flex-1 max-md:pl-8 max-md:text-center">
              <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">
                Reservá tu consulta médica
              </h2>
              <p className="mt-0.5 text-sm text-pub-muted">
                Elegí profesional y horario sin salir de acá.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="rounded-md p-1 text-pub-muted transition hover:text-pub-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-700"
            >
              <X className="size-5" />
            </button>
          </header>
          <div className="flex-1 overflow-y-auto px-5 py-5">
            {setup ? (
              <LinkCodeGate doctors={setup.doctors} tz={setup.tz} compact onDone={onDone} />
            ) : failed ? (
              <p role="alert" className="text-sm text-red-900">
                No pudimos cargar los profesionales.{" "}
                <button
                  type="button"
                  onClick={() => {
                    setFailed(false);
                    setAttempt((a) => a + 1);
                  }}
                  className="font-medium underline underline-offset-2"
                >
                  Reintentar
                </button>
              </p>
            ) : (
              <GreenLoader label="Cargando profesionales" />
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>,
    document.body,
  );
}
