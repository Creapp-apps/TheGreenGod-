"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { rescheduleAppointment, type AppointmentRow } from "@/app/admin/turnos/actions";
import type { Slot } from "@/lib/turnos/slots";
import { daysBetween, type View } from "./calendar-math";
import { TimeGrid } from "./time-grid";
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
};

export function CalendarShell(props: ShellProps) {
  const { doctor, tz, view, today, range, slots, appointments, names, codes, isAdmin } = props;
  const router = useRouter();
  const [booking, setBooking] = useState<Slot | null>(null);
  const [open, setOpen] = useState<AppointmentRow | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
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
              appointments={appointments}
              names={names}
              doctorActive={doctor.active}
              onBook={setBooking}
              onOpen={setOpen}
              onMove={onMove}
            />
          </div>
          <div className="md:hidden">
            <MobileList
              days={days}
              tz={tz}
              today={today}
              slots={slots}
              appointments={appointments}
              names={names}
              doctorActive={doctor.active}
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
          appointments={appointments}
          names={names}
          hrefForDay={(d) => turnosHref({ medico: doctor.id, vista: "dia", fecha: d })}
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
