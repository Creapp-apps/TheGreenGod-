"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { rescheduleAppointment, type AppointmentRow } from "@/app/admin/turnos/actions";
import type { Slot } from "@/lib/turnos/slots";
import { daysBetween, type View } from "./calendar-math";
import { useAgendaControls } from "./agenda-controls";
import { NewAppointmentDialog } from "./new-appointment-dialog";
import { BASE_PX_PER_HOUR, TimeGrid } from "./time-grid";
import { MobileList } from "./mobile-list";
import { MonthGrid } from "./month-grid";
import { errorMessage } from "./helpers";
import { turnosHref } from "./calendar-toolbar";
import { BookDialog } from "./book-dialog";
import { AppointmentPopover } from "./appointment-popover";

export type ShellProps = {
  doctor: { id: string; full_name: string; active: boolean };
  tz: string;
  view: View;
  anchor: string;
  today: string;
  range: { from: string; to: string };
  slots: Slot[];
  appointments: AppointmentRow[];
  names: Record<string, string>;
  codes: Record<string, string>;
  isAdmin: boolean;
  /** Gestión completa (reservar, editar, reprogramar, cancelar). El Médico solo marca atendido/ausente. */
  canManage?: boolean;
};

export function CalendarShell(props: ShellProps) {
  const { doctor, tz, view, today, range, slots, appointments, names, codes, isAdmin } = props;
  const canManage = props.canManage ?? true;
  const router = useRouter();
  const [booking, setBooking] = useState<Slot | null>(null);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<AppointmentRow | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const { zoom, showInactive } = useAgendaControls();
  const shown = showInactive ? appointments : appointments.filter((a) => a.status !== "cancelado" && a.status !== "ausente");
  const days = daysBetween(range.from, range.to);

  async function onMove(id: string, startsAt: string) {
    setMoveError(null);
    const res = await rescheduleAppointment(id, startsAt);
    if (res.ok) router.refresh();
    else {
      setMoveError(errorMessage(res.error));
      if (res.error === "slot_ocupado" || res.error === "slot_invalido") router.refresh();
    }
  }

  return (
    <div className="space-y-3">
      {!doctor.active && (
        <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          Este médico está inactivo: no se pueden reservar turnos nuevos.
        </p>
      )}
      <p className="text-xs text-neutral-500">Horarios en hora del club ({tz}).</p>
      {moveError && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">
          {moveError}
        </p>
      )}
      {view !== "mes" && (
        <>
          <div className="hidden md:block">
            <TimeGrid
              days={days}
              tz={tz}
              today={today}
              slots={slots}
              appointments={shown}
              names={names}
              doctorActive={doctor.active && canManage}
              onBook={setBooking}
              onOpen={setOpen}
              onMove={canManage ? onMove : undefined}
              pxPerHour={Math.round((BASE_PX_PER_HOUR * zoom) / 100)}
            />
          </div>
          <div className="md:hidden">
            <MobileList
              days={days}
              tz={tz}
              today={today}
              slots={slots}
              appointments={shown}
              names={names}
              doctorActive={doctor.active && canManage}
              onBook={setBooking}
              onOpen={setOpen}
            />
          </div>
        </>
      )}
      {view === "mes" && (
        <MonthGrid
          from={range.from}
          to={range.to}
          anchor={props.anchor}
          today={today}
          tz={tz}
          appointments={shown}
          names={names}
          hrefForDay={(d) => turnosHref({ medico: doctor.id, vista: "dia", fecha: d })}
        />
      )}
      {canManage && doctor.active && (
        <button
          type="button"
          onClick={() => setCreating(true)}
          aria-label="Agendar un nuevo turno"
          title="Nuevo turno"
          className="group fixed bottom-6 right-6 z-40 inline-flex size-14 items-center justify-center rounded-full bg-neutral-900 text-white max-md:bottom-[calc(83px+env(safe-area-inset-bottom)+1rem)] max-md:bg-m-primary shadow-lg shadow-black/25 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 active:scale-95 motion-reduce:transition-none"
        >
          <Plus className="size-6 transition-transform duration-300 group-hover:rotate-90 motion-reduce:transform-none" aria-hidden="true" />
        </button>
      )}
      {creating && (
        <NewAppointmentDialog
          doctorId={doctor.id}
          doctorName={doctor.full_name}
          tz={tz}
          initialDate={today}
          onClose={() => setCreating(false)}
        />
      )}
      {booking && (
        <BookDialog
          doctorId={doctor.id}
          doctorName={doctor.full_name}
          slot={booking}
          tz={tz}
          onClose={() => setBooking(null)}
        />
      )}
      {open && (
        <AppointmentPopover
          appointment={open}
          tz={tz}
          patient={names[open.contact_id] ?? "Paciente"}
          code={codes[open.contact_id]}
          isAdmin={isAdmin}
          canManage={canManage}
          onClose={() => setOpen(null)}
          onRemoved={() => {
            setOpen(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
