"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { setAppointmentStatus, type AppointmentRow } from "@/app/admin/turnos/actions";
import type { ApptEvent } from "@/lib/turnos/types";
import { isSafeHttpUrl } from "@/lib/turnos/url";
import { allowedEvents, errorMessage, EVENT_LABEL, formatDay, formatTime } from "./helpers";
import { EditAppointmentDialog } from "./edit-appointment-dialog";
import { DeleteAppointmentDialog } from "./delete-appointment-dialog";

export function AppointmentActions({
  appointment,
  tz,
  patient,
  isAdmin = false,
  canManage = true,
  onRemoved,
}: {
  appointment: AppointmentRow;
  tz: string;
  patient: string;
  isAdmin?: boolean;
  /** Sin esto (Médico): solo "Atendido" y "Ausente"; sin Editar, Cancelar ni Eliminar. */
  canManage?: boolean;
  /** El padre anima la salida de la fila y refresca. */
  onRemoved: (id: string) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  function run(event: ApptEvent) {
    setError(null);
    start(async () => {
      const res = await setAppointmentStatus(appointment.id, event);
      if (!res.ok) setError(errorMessage(res.error));
      else router.refresh();
    });
  }

  const events = allowedEvents(appointment.status).filter((e) => canManage || e === "atender" || e === "ausente");
  const btn = "rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-100 disabled:opacity-50";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {events.map((e) => (
          <button key={e} type="button" disabled={pending} onClick={() => run(e)} className={btn}>
            {EVENT_LABEL[e]}
          </button>
        ))}
        {canManage && (
          <button type="button" onClick={() => setEditing(true)} className={`${btn} inline-flex items-center gap-1`}>
            <Pencil className="size-3" aria-hidden="true" /> Editar
          </button>
        )}
        {isAdmin && (
          <button
            type="button"
            onClick={() => setDeleting(true)}
            className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1 text-xs text-red-700 hover:bg-red-50"
          >
            <Trash2 className="size-3" aria-hidden="true" /> Eliminar
          </button>
        )}
      </div>
      {(appointment.meeting_url || appointment.notes) && (
        <div className="text-xs text-neutral-600">
          {appointment.meeting_url &&
            (isSafeHttpUrl(appointment.meeting_url) ? (
              <a href={appointment.meeting_url} target="_blank" rel="noreferrer" className="underline">
                Videollamada
              </a>
            ) : (
              <span>{appointment.meeting_url}</span>
            ))}
          {appointment.notes && <p>{appointment.notes}</p>}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {editing && (
        <EditAppointmentDialog appointment={appointment} tz={tz} patient={patient} onClose={() => setEditing(false)} />
      )}
      {deleting && (
        <DeleteAppointmentDialog
          id={appointment.id}
          summary={`${patient} · ${formatDay(appointment.starts_at, tz)} · ${formatTime(appointment.starts_at, tz)}`}
          onClose={() => setDeleting(false)}
          onDeleted={() => {
            setDeleting(false);
            onRemoved(appointment.id);
          }}
        />
      )}
    </div>
  );
}
