"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Loader2, X } from "lucide-react";
import { getFreeSlots } from "@/app/admin/turnos/actions";
import type { Slot } from "@/lib/turnos/slots";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { BookForm } from "./book-dialog";
import { slotLabel } from "./helpers";

/** "Nuevo turno": 1) elegir fecha y horario libre del médico, 2) cargar al paciente. */
export function NewAppointmentDialog({
  doctorId,
  doctorName,
  tz,
  initialDate,
  onClose,
}: {
  doctorId: string;
  doctorName: string;
  tz: string;
  /** YYYY-MM-DD en la zona del club. */
  initialDate: string;
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState(initialDate);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<Slot | null>(null);

  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga de horarios al cambiar la fecha
    setSlots(null);
    setFailed(false);
    getFreeSlots(doctorId, date)
      .then((r) => {
        if (!alive) return;
        if (r.ok) setSlots(r.slots ?? []);
        else {
          setFailed(true);
          setSlots([]);
        }
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
        setSlots([]);
      });
    return () => {
      alive = false;
    };
  }, [doctorId, date]);

  const x = reduce ? 0 : 24;
  return (
    <AnimatedModal onClose={onClose} label="Nuevo turno" busy={busy}>
      {(requestClose) => (
        <AnimatePresence mode="wait" initial={false}>
          {picked ? (
            <motion.div
              key="datos"
              initial={{ opacity: 0, x }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -x }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              <BookForm
                doctorId={doctorId}
                doctorName={doctorName}
                slot={picked}
                tz={tz}
                onClose={requestClose}
                onBack={() => setPicked(null)}
                onBusy={setBusy}
              />
            </motion.div>
          ) : (
            <motion.div
              key="horario"
              className="space-y-4 p-6"
              initial={{ opacity: 0, x: -x }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">Nuevo turno</h2>
                <button type="button" onClick={requestClose} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
                  <X className="size-4" />
                </button>
              </div>
              <p className="text-sm text-neutral-600">
                Elegí el día y el horario libre de <strong>{doctorName}</strong>.
              </p>
              <DatePicker value={date} onChange={(v) => v && setDate(v)} clearable={false} aria-label="Fecha del turno" className="w-52" />
              <div className="min-h-24" aria-live="polite">
                {slots === null ? (
                  <div className="flex flex-wrap gap-2" aria-busy="true" aria-label="Buscando horarios">
                    {Array.from({ length: 8 }).map((_, i) => (
                      <span key={i} className="h-8 w-28 animate-pulse rounded-md bg-neutral-100" />
                    ))}
                  </div>
                ) : failed ? (
                  <p role="alert" className="text-sm text-red-600">
                    No pudimos cargar los horarios. Probá con otra fecha.
                  </p>
                ) : slots.length === 0 ? (
                  <p className="text-sm text-neutral-500">No hay horarios libres ese día.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {slots.map((s, i) => (
                      <motion.button
                        key={s.starts_at}
                        type="button"
                        onClick={() => setPicked(s)}
                        initial={{ opacity: 0, y: reduce ? 0 : 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(i, 12) * 0.02, duration: 0.2 }}
                        whileTap={{ scale: 0.96 }}
                        className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm transition-colors hover:border-emerald-600 hover:bg-emerald-50"
                      >
                        {slotLabel(s.starts_at, s.ends_at, tz)}
                      </motion.button>
                    ))}
                  </div>
                )}
              </div>
              {slots === null && (
                <p className="flex items-center gap-2 text-xs text-neutral-500">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Buscando horarios…
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      )}
    </AnimatedModal>
  );
}
