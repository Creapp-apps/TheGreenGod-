"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Lock, X } from "lucide-react";
import { GreenLoader } from "@/components/publico/green-loader";
import { getPublicBookingSetup, type DoctorPayment } from "@/app/(public)/actions";
import type { BookingDoctor } from "@/components/publico/booking-flow";
import { LinkCodeGate } from "@/components/publico/turnos/link-code-gate";
import { DoctorAvatar } from "@/components/publico/turnos/doctor-profile-view";
import { prefersReducedMotion } from "@/lib/publico/motion";

type Setup = { doctors: BookingDoctor[]; tz: string; consulta: string; payments: DoctorPayment[] };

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
  // Modo foco: mientras se completa la historia clínica el panel ocupa toda la pantalla y la web de fondo desaparece.
  const [focus, setFocus] = useState<{ doctorName?: string; avatarUrl?: string | null } | null>(null);
  const [confirmExit, setConfirmExit] = useState(false);
  const onFocusMode = useCallback((on: boolean, info?: { doctorName?: string; avatarUrl?: string | null }) => {
    setFocus(on ? (info ?? {}) : null);
    if (!on) setConfirmExit(false);
  }, []);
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
      // Con datos clínicos a medio cargar, antes de salir se pide confirmación.
      if (focus) setConfirmExit(true);
      else onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose, focus]);

  const requestClose = () => (focus ? setConfirmExit(true) : onClose());

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="turnos-backdrop"
          aria-hidden="true"
          onClick={requestClose}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0.1 : 0.35 }}
          // La web de fondo se desenfoca y se oscurece: mientras se completan datos importantes no tiene que competir con el panel.
          className="fixed inset-0 z-[99] bg-black/55 backdrop-blur-md"
        />
      )}
      {open && (
        <motion.aside
          key="turnos-toast"
          role="dialog"
          aria-label="Tramitar mi REPROCANN"
          initial={reduced ? { opacity: 0 } : { x: "110%", opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={reduced ? { opacity: 0 } : { x: "110%", opacity: 0 }}
          transition={reduced ? { duration: 0.15 } : { type: "spring", stiffness: 260, damping: 30 }}
          // Posición por estilo (no por clases) para animar con CSS entre el panel lateral y la pantalla completa.
          style={
            focus
              ? { top: 0, right: 0, bottom: 0, left: 0, borderRadius: 0 }
              : { top: "0.75rem", right: "0.75rem", bottom: "0.75rem", left: "max(0.75rem, calc(100vw - 28.75rem))", borderRadius: "1.5rem" }
          }
          className="fixed z-[100] flex flex-col overflow-hidden border border-pub-line bg-white shadow-2xl shadow-black/40 transition-[top,right,bottom,left,border-radius] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none pub-dark"
        >
          <header className="flex items-start justify-between gap-3 border-b border-pub-line bg-pub-mist px-5 py-4">
            {focus ? (
              <div className="mx-auto flex w-full max-w-4xl items-center gap-3">
                <DoctorAvatar url={focus.avatarUrl ?? null} name={focus.doctorName ?? "Profesional"} className="size-11 text-base" />
                <div className="min-w-0">
                  <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Historia clínica</h2>
                  <p className="flex items-center gap-1.5 text-sm text-pub-muted">
                    <Lock className="size-3.5 shrink-0 text-pub-lime" aria-hidden="true" />
                    <span className="truncate">{focus.doctorName ? `${focus.doctorName} · ` : ""}Secreto profesional: solo la ve tu médica</span>
                  </p>
                </div>
              </div>
            ) : (
            <div className="max-md:flex-1 max-md:pl-8 max-md:text-center">
              <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">
                Tramitá tu REPROCANN
              </h2>
              <p className="mt-0.5 text-sm text-pub-muted">
                Te guiamos paso a paso, sin salir de acá.
              </p>
            </div>
            )}
            <button
              type="button"
              onClick={requestClose}
              aria-label="Cerrar"
              className="rounded-md p-1 text-pub-muted transition hover:text-pub-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-700"
            >
              <X className="size-5" />
            </button>
          </header>
          <div className="flex-1 overflow-y-auto px-5 py-5">
            <div className={`mx-auto w-full transition-[max-width] duration-500 ${focus ? "max-w-4xl" : "max-w-none"}`}>
            {setup ? (
              <LinkCodeGate doctors={setup.doctors} tz={setup.tz} consulta={setup.consulta} payments={setup.payments} compact onDone={onDone} onFocusMode={onFocusMode} />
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
          </div>
          <AnimatePresence>
            {confirmExit && (
              <motion.div
                key="confirm-exit"
                role="alertdialog"
                aria-labelledby="exit-title"
                aria-describedby="exit-desc"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="absolute inset-0 z-10 grid place-items-center bg-black/70 p-5"
              >
                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                  className="w-full max-w-sm space-y-4 rounded-2xl border border-pub-line-dark bg-pub-night-2 p-6 text-left"
                >
                  <h3 id="exit-title" className="font-pub-serif text-xl font-semibold text-pub-on-night">¿Salir de tu historia clínica?</h3>
                  <p id="exit-desc" className="text-sm leading-relaxed text-pub-on-night-dim">Si salís ahora, se pierde lo que cargaste. Por tu privacidad no guardamos borradores.</p>
                  <div className="flex flex-wrap gap-3">
                    <button type="button" autoFocus onClick={() => setConfirmExit(false)} className="min-h-11 rounded-lg bg-pub-lime px-5 text-sm font-bold text-pub-night hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
                      Seguir completando
                    </button>
                    <button type="button" onClick={() => { setConfirmExit(false); onClose(); }} className="min-h-11 rounded-lg border-2 border-pub-on-night/40 px-5 text-sm font-bold text-pub-on-night hover:border-pub-lime hover:text-pub-lime focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
                      Salir
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.aside>
      )}
    </AnimatePresence>,
    document.body,
  );
}
