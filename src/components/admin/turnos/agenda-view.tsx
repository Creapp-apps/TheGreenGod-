"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AppointmentRow } from "@/app/admin/turnos/actions";
import type { Slot } from "@/lib/turnos/slots";
import { BookDialog } from "./book-dialog";
import { AppointmentActions } from "./appointment-actions";
import { dayKey, formatDay, formatTime, originBadge, slotLabel, STATUS_LABEL } from "./helpers";

export function AgendaView({
  doctor,
  tz,
  slots,
  appointments,
  names,
  isAdmin = false,
}: {
  doctor: { id: string; full_name: string; active: boolean };
  tz: string;
  slots: Slot[];
  appointments: AppointmentRow[];
  names: Record<string, string>;
  isAdmin?: boolean;
}) {
  const router = useRouter();
  const [booking, setBooking] = useState<Slot | null>(null);
  // Turno recién eliminado: se desliza hacia afuera antes de refrescar la agenda.
  const [removingId, setRemovingId] = useState<string | null>(null);
  const onRemoved = (id: string) => {
    setRemovingId(id);
    setTimeout(() => {
      router.refresh();
      setRemovingId(null);
    }, 520);
  };

  const days = [...new Set([...slots.map((s) => dayKey(s.starts_at, tz)), ...appointments.map((a) => dayKey(a.starts_at, tz))])].sort();

  if (days.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">
        No hay horarios ni turnos en este rango.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      {!doctor.active && (
        <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          Este médico está inactivo: no se pueden reservar turnos nuevos.
        </p>
      )}
      <p className="text-xs text-neutral-500">Horarios en hora del club ({tz}).</p>
      {days.map((day) => {
        const daySlots = slots.filter((s) => dayKey(s.starts_at, tz) === day);
        const dayAppts = appointments.filter((a) => dayKey(a.starts_at, tz) === day);
        const sample = daySlots[0]?.starts_at ?? dayAppts[0].starts_at;
        return (
          <section key={day} className="space-y-3">
            <h2 className="text-sm font-semibold capitalize">{formatDay(sample, tz)}</h2>
            {dayAppts.length > 0 && (
              <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200">
                {dayAppts.map((a) => (
                  <li
                    key={a.id}
                    style={{ "--row-h": "260px" } as React.CSSProperties}
                    className={`space-y-2 p-3 ${removingId === a.id ? "tgg-row-out" : ""}`}
                  >
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium">
                        {formatTime(a.starts_at, tz)} - {formatTime(a.ends_at, tz)}
                      </span>
                      <span>{names[a.contact_id] ?? "Paciente"}</span>
                      <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">{STATUS_LABEL[a.status]}</span>
                      {originBadge(a.origin) && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900">
                          {originBadge(a.origin)?.label}
                        </span>
                      )}
                    </div>
                    <AppointmentActions
                      appointment={a}
                      tz={tz}
                      patient={names[a.contact_id] ?? "Paciente"}
                      isAdmin={isAdmin}
                      onRemoved={onRemoved}
                    />
                  </li>
                ))}
              </ul>
            )}
            {daySlots.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {daySlots.map((s) => (
                  <button
                    key={s.starts_at}
                    type="button"
                    disabled={!doctor.active}
                    onClick={() => setBooking(s)}
                    className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100 disabled:opacity-50"
                  >
                    {slotLabel(s.starts_at, s.ends_at, tz)}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-sm text-neutral-500">Sin horarios libres.</p>
            )}
          </section>
        );
      })}
      {booking && (
        <BookDialog
          doctorId={doctor.id}
          doctorName={doctor.full_name}
          slot={booking}
          tz={tz}
          onClose={() => setBooking(null)}
        />
      )}
    </div>
  );
}
