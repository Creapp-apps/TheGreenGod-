"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  setAppointmentStatus,
  updateAppointmentDetails,
  type AppointmentRow,
} from "@/app/admin/turnos/actions";
import type { ApptEvent } from "@/lib/turnos/types";
import { isSafeHttpUrl } from "@/lib/turnos/url";
import { allowedEvents, errorMessage, EVENT_LABEL } from "./helpers";

export function AppointmentActions({ appointment }: { appointment: AppointmentRow }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(appointment.meeting_url ?? "");
  const [notes, setNotes] = useState(appointment.notes ?? "");

  function run(event: ApptEvent) {
    setError(null);
    start(async () => {
      const res = await setAppointmentStatus(appointment.id, event);
      if (!res.ok) setError(errorMessage(res.error));
      else router.refresh();
    });
  }

  function save() {
    setError(null);
    start(async () => {
      const res = await updateAppointmentDetails(appointment.id, { meeting_url: url, notes });
      if (!res.ok) setError(errorMessage(res.error));
      else {
        setEditing(false);
        router.refresh();
      }
    });
  }

  const events = allowedEvents(appointment.status);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {events.map((e) => (
          <button
            key={e}
            type="button"
            disabled={pending}
            onClick={() => run(e)}
            className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-100 disabled:opacity-50"
          >
            {EVENT_LABEL[e]}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="rounded-md px-2.5 py-1 text-xs text-neutral-600 hover:bg-neutral-100"
        >
          {editing ? "Cerrar" : "Editar link y nota"}
        </button>
      </div>
      {!editing && (appointment.meeting_url || appointment.notes) && (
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
      {editing && (
        <div className="space-y-2">
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Link de videollamada"
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm outline-none focus:border-neutral-900"
          />
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notas"
            rows={2}
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm outline-none focus:border-neutral-900"
          />
          <button
            type="button"
            disabled={pending}
            onClick={save}
            className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
          >
            Guardar
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
