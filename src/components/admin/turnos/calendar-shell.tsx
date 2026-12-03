"use client";

import type { AppointmentRow } from "@/app/admin/turnos/actions";
import type { Slot } from "@/lib/turnos/slots";
import type { View } from "./calendar-math";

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
  return (
    <p className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">
      {props.appointments.length} turnos · vista {props.view}
    </p>
  );
}
