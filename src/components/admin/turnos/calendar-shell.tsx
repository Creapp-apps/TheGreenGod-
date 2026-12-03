"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AppointmentRow } from "@/app/admin/turnos/actions";
import type { Slot } from "@/lib/turnos/slots";
import { daysBetween, type View } from "./calendar-math";
import { TimeGrid } from "./time-grid";
import { MonthGrid } from "./month-grid";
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
  isAdmin: boolean;
};

export function CalendarShell(props: ShellProps) {
  const { doctor, tz, view, today, range, slots, appointments, names, isAdmin } = props;
  const router = useRouter();
  const [booking, setBooking] = useState<Slot | null>(null);
  const [open, setOpen] = useState<AppointmentRow | null>(null);
  const days = daysBetween(range.from, range.to);

  return (
    <div className="space-y-3">
      {!doctor.active && (
        <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          Este médico está inactivo: no se pueden reservar turnos nuevos.
        </p>
      )}
      <p className="text-xs text-neutral-500">Horarios en hora del club ({tz}).</p>
      {view !== "mes" && (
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
        />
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
