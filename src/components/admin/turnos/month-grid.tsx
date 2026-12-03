"use client";

import Link from "next/link";
import type { AppointmentRow } from "@/app/admin/turnos/actions";
import { cn } from "@/lib/utils";
import { daysBetween, STATUS_STYLE } from "./calendar-math";
import { dayKey, formatTime } from "./helpers";

const MAX_PER_CELL = 3;
const WEEKDAYS = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];

export function MonthGrid({
  from,
  to,
  anchor,
  today,
  tz,
  appointments,
  names,
  hrefForDay,
}: {
  from: string;
  to: string;
  anchor: string;
  today: string;
  tz: string;
  appointments: AppointmentRow[];
  names: Record<string, string>;
  hrefForDay: (day: string) => string;
}) {
  const days = daysBetween(from, to);
  const month = anchor.slice(0, 7);
  return (
    <div className="overflow-x-auto rounded-lg border border-neutral-200">
      <div className="min-w-[640px]">
        <div className="grid grid-cols-7 border-b border-neutral-200 bg-neutral-50 text-center text-xs font-medium text-neutral-600">
          {WEEKDAYS.map((w) => (
            <div key={w} className="py-2 capitalize">
              {w}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const list = appointments.filter((a) => dayKey(a.starts_at, tz) === d);
            const extra = list.length - MAX_PER_CELL;
            return (
              <div
                key={d}
                className={cn(
                  "min-h-28 space-y-1 border-b border-l border-neutral-200 p-1.5 text-xs",
                  d.slice(0, 7) !== month && "bg-neutral-50/60 text-neutral-400",
                )}
              >
                <Link
                  href={hrefForDay(d)}
                  className={cn(
                    "inline-block rounded-full px-1.5 font-medium hover:bg-neutral-100",
                    d === today && "bg-emerald-600 text-white hover:bg-emerald-700",
                  )}
                >
                  {Number(d.slice(8))}
                </Link>
                {list.slice(0, MAX_PER_CELL).map((a) => (
                  <Link
                    key={a.id}
                    href={hrefForDay(d)}
                    className={cn("block truncate rounded border px-1 py-0.5", STATUS_STYLE[a.status])}
                  >
                    {formatTime(a.starts_at, tz)} {names[a.contact_id] ?? "Paciente"}
                  </Link>
                ))}
                {extra > 0 && (
                  <Link href={hrefForDay(d)} className="block px-1 text-neutral-600 hover:underline">
                    +{extra} más
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
