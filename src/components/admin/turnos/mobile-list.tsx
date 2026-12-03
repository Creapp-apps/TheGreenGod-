"use client";

import { useEffect, useState } from "react";
import type { AppointmentRow } from "@/app/admin/turnos/actions";
import type { Slot } from "@/lib/turnos/slots";
import { cn } from "@/lib/utils";
import { STATUS_STYLE } from "./calendar-math";
import { dayKey, formatDay, formatTime, originBadge, slotLabel, STATUS_LABEL } from "./helpers";

export function MobileList({
  days,
  tz,
  today,
  slots,
  appointments,
  names,
  doctorActive,
  onBook,
  onOpen,
}: {
  days: string[];
  tz: string;
  today: string;
  slots: Slot[];
  appointments: AppointmentRow[];
  names: Record<string, string>;
  doctorActive: boolean;
  onBook: (s: Slot) => void;
  onOpen: (a: AppointmentRow) => void;
}) {
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="space-y-5">
      {days.map((d) => {
        const appts = appointments.filter((a) => dayKey(a.starts_at, tz) === d);
        const free = slots.filter((s) => dayKey(s.starts_at, tz) === d);
        return (
          <section key={d} className="space-y-2">
            <h3 className={cn("font-pub-serif text-xl capitalize", d === today && "text-m-primary")}>
              {formatDay(`${d}T15:00:00Z`, "UTC")}
              {d === today && " · hoy"}
            </h3>
            {appts.map((a) => {
              const origin = originBadge(a.origin);
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onOpen(a)}
                  className={cn("flex min-h-14 w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border px-4 py-3 text-left text-sm", STATUS_STYLE[a.status])}
                >
                  <span className="font-medium">
                    {formatTime(a.starts_at, tz)} - {formatTime(a.ends_at, tz)}
                  </span>
                  <span>{names[a.contact_id] ?? "Paciente"}</span>
                  <span className="text-xs">{STATUS_LABEL[a.status]}</span>
                  {origin && <span className="rounded bg-white/60 px-1 text-[10px] font-medium">{origin.label}</span>}
                </button>
              );
            })}
            {free.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {free.map((s) => (
                  <button
                    key={s.starts_at}
                    type="button"
                    disabled={!doctorActive || (nowMs !== null && Date.parse(s.starts_at) <= nowMs)}
                    onClick={() => onBook(s)}
                    className="min-h-10 rounded-full border border-m-primary/30 bg-m-primary-tint/50 px-4 text-sm font-medium text-m-primary hover:bg-m-primary-tint disabled:opacity-40"
                  >
                    {slotLabel(s.starts_at, s.ends_at, tz)}
                  </button>
                ))}
              </div>
            ) : (
              appts.length === 0 && <p className="text-xs text-neutral-500">Sin horarios.</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
