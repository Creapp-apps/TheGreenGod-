"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import {
  getRescheduleSlots,
  rescheduleAppointment,
  updateAppointmentDetails,
  type AppointmentRow,
} from "@/app/admin/turnos/actions";
import type { Slot } from "@/lib/turnos/slots";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { cn } from "@/lib/utils";
import { errorMessage, formatDay, formatTime, slotLabel } from "./helpers";

const input = "w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm outline-none focus:border-neutral-900";

// Editar un turno: reprogramar (fecha + horario libre del mismo médico) y ajustar link y nota.
export function EditAppointmentDialog({
  appointment,
  tz,
  patient,
  onClose,
}: {
  appointment: AppointmentRow;
  tz: string;
  patient: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const initialDate = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(appointment.starts_at));
  const [date, setDate] = useState(initialDate);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [chosen, setChosen] = useState<string>(appointment.starts_at);
  const [url, setUrl] = useState(appointment.meeting_url ?? "");
  const [notes, setNotes] = useState(appointment.notes ?? "");
  const canMove = appointment.status === "pendiente_pago" || appointment.status === "confirmado";

  useEffect(() => {
    if (!canMove) return;
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga de horarios al cambiar la fecha
    setSlots(null);
    getRescheduleSlots(appointment.id, date)
      .then((r) => alive && setSlots(r.ok ? (r.slots ?? []) : []))
      .catch(() => alive && setSlots([]));
    return () => {
      alive = false;
    };
  }, [appointment.id, date, canMove]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector('[role="listbox"]')) return;
      e.stopPropagation();
      if (!pending) onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, pending]);

  function save() {
    setError(null);
    start(async () => {
      if (canMove && chosen !== appointment.starts_at) {
        const r = await rescheduleAppointment(appointment.id, chosen);
        if (!r.ok) {
          setError(errorMessage(r.error));
          if (r.error === "slot_ocupado" || r.error === "slot_invalido") router.refresh();
          return;
        }
      }
      const d = await updateAppointmentDetails(appointment.id, { meeting_url: url, notes });
      if (!d.ok) {
        setError(errorMessage(d.error));
        return;
      }
      router.refresh();
      onClose();
    });
  }

  // El horario actual solo aparece como opción si cae en la fecha elegida.
  const currentInDate = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(appointment.starts_at)) === date;
  const options: Slot[] = [
    ...(currentInDate && slots ? [{ starts_at: appointment.starts_at, ends_at: appointment.ends_at }] : []),
    ...(slots ?? []).filter((s) => s.starts_at !== appointment.starts_at),
  ].sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Editar turno"
      className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/45 p-4"
      onClick={(e) => e.target === e.currentTarget && !pending && onClose()}
    >
      <div className="w-full max-w-lg space-y-4 rounded-xl bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Editar turno</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>
        <p className="text-sm text-neutral-600">
          {patient} · <span className="capitalize">{formatDay(appointment.starts_at, tz)}</span> ·{" "}
          {formatTime(appointment.starts_at, tz)}
        </p>

        {canMove ? (
          <div className="space-y-2">
            <span className="block text-sm font-medium">Reprogramar</span>
            <DatePicker value={date} onChange={(v) => v && setDate(v)} clearable={false} aria-label="Fecha del turno" className="w-48" />
            {slots === null ? (
              <p className="flex items-center gap-2 text-sm text-neutral-500">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Buscando horarios…
              </p>
            ) : options.length === 0 ? (
              <p className="text-sm text-neutral-500">No hay horarios libres ese día.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {options.map((s) => (
                  <button
                    key={s.starts_at}
                    type="button"
                    onClick={() => setChosen(s.starts_at)}
                    aria-pressed={chosen === s.starts_at}
                    className={cn(
                      "rounded-md border px-3 py-1.5 text-sm transition-colors",
                      chosen === s.starts_at
                        ? "border-neutral-900 bg-neutral-900 text-white"
                        : "border-neutral-300 hover:bg-neutral-100",
                    )}
                  >
                    {slotLabel(s.starts_at, s.ends_at, tz)}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="rounded-md bg-neutral-100 p-3 text-sm text-neutral-600">
            Este turno ya está cerrado: solo se puede editar el link y la nota.
          </p>
        )}

        <div className="space-y-2">
          <label className="block text-sm font-medium" htmlFor="appt-url">Link de videollamada</label>
          <input id="appt-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" className={input} />
          <label className="block text-sm font-medium" htmlFor="appt-notes">Notas</label>
          <textarea id="appt-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={input} />
        </div>

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={pending} className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50">
            Cancelar
          </button>
          <button type="button" onClick={save} disabled={pending} className="flex items-center gap-2 rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60">
            {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            Guardar cambios
          </button>
        </div>
      </div>
    </div>
  );
}
