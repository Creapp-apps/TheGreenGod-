"use client";

import { useEffect, useState } from "react";
import type { AppointmentRow } from "@/app/admin/turnos/actions";
import type { Slot } from "@/lib/turnos/slots";
import { blockPosition, gridHours, layoutOverlaps, minutesOfDay } from "./calendar-math";
import { AppointmentBlock } from "./appointment-block";
import { dayKey, slotLabel, STATUS_LABEL } from "./helpers";

const isInactive = (s: string) => s === "cancelado" || s === "ausente";

export const BASE_PX_PER_HOUR = 64;

const dayHead = (day: string) =>
  new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "short", day: "numeric" }).format(
    new Date(`${day}T00:00:00Z`),
  );

export function TimeGrid({
  days,
  tz,
  today,
  slots,
  appointments,
  names,
  doctorActive,
  onBook,
  onOpen,
  onMove,
  pxPerHour = BASE_PX_PER_HOUR,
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
  onMove?: (id: string, startsAt: string) => void;
  pxPerHour?: number;
}) {
  const PX_PER_HOUR = pxPerHour;
  const [now, setNow] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; ms: number } | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date().toISOString());
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);

  // Solo se suelta en franjas futuras de la misma duración que el turno (lo que acepta el servidor).
  const canDrop = (s: Slot) =>
    !!drag && now !== null && Date.parse(s.starts_at) > Date.parse(now) && Date.parse(s.ends_at) - Date.parse(s.starts_at) === drag.ms;
  // El "hoy" se recalcula en el cliente para que la línea de ahora cambie de día sin recargar.
  const todayNow = now ? dayKey(now, tz) : today;
  const isPast = (s: Slot) => now !== null && Date.parse(s.starts_at) <= Date.parse(now);
  const inRange = (iso: string) => days.includes(dayKey(iso, tz));
  const grid = gridHours([...appointments.filter((a) => inRange(a.starts_at)), ...slots.filter((s) => inRange(s.starts_at))], tz);
  const hours = Array.from({ length: grid.endHour - grid.startHour }, (_, i) => grid.startHour + i);
  const height = hours.length * PX_PER_HOUR;
  const nowTop = now
    ? ((minutesOfDay(now, tz) - grid.startHour * 60) * PX_PER_HOUR) / 60
    : null;
  const nowInGrid = nowTop !== null && nowTop >= 0 && nowTop <= height;

  return (
    <div className="overflow-x-auto rounded-lg border border-neutral-200">
      <div className="min-w-[640px]">
        <div className="flex border-b border-neutral-200 bg-neutral-50 text-xs">
          <div className="w-12 shrink-0" />
          {days.map((d) => (
            <div
              key={d}
              className={`flex-1 border-l border-neutral-200 px-2 py-2 text-center font-medium capitalize ${d === todayNow ? "text-emerald-800" : "text-neutral-600"}`}
            >
              <span className={d === todayNow ? "rounded-full bg-emerald-600 px-2 py-0.5 text-white" : ""}>{dayHead(d)}</span>
            </div>
          ))}
        </div>
        <div className="flex">
          <div className="relative w-12 shrink-0" style={{ height }}>
            {hours.map((h, i) => (
              <span
                key={h}
                className="absolute right-1 -translate-y-1/2 text-[10px] text-neutral-400"
                style={{ top: i * PX_PER_HOUR, display: i === 0 ? "none" : undefined }}
              >
                {String(h).padStart(2, "0")}:00
              </span>
            ))}
          </div>
          <div className="relative flex flex-1">
          {nowInGrid && (
            <div className="pointer-events-none absolute inset-x-0 z-20 flex items-center" style={{ top: nowTop! }}>
              <span className="-ml-1 size-2 shrink-0 rounded-full bg-red-500" />
              <span className="h-px flex-1 bg-red-500" />
            </div>
          )}
          {days.map((d) => {
            const dayAppts = appointments.filter((a) => dayKey(a.starts_at, tz) === d);
            const daySlots = slots.filter((s) => dayKey(s.starts_at, tz) === d);
            return (
              <div
                key={d}
                className="relative flex-1 border-l border-neutral-200"
                style={{
                  height,
                  backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${PX_PER_HOUR - 1}px, rgb(229 229 229) ${PX_PER_HOUR - 1}px, rgb(229 229 229) ${PX_PER_HOUR}px)`,
                }}
              >
                {daySlots.map((s) => {
                  const pos = blockPosition(s, d, tz, grid, PX_PER_HOUR);
                  if (!pos) return null;
                  return (
                    <button
                      key={s.starts_at}
                      type="button"
                      disabled={!doctorActive || isPast(s)}
                      onClick={() => onBook(s)}
                      onDragOver={(e) => canDrop(s) && e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (drag && onMove && canDrop(s)) onMove(drag.id, s.starts_at);
                        setDrag(null);
                      }}
                      title={slotLabel(s.starts_at, s.ends_at, tz)}
                      style={{ top: pos.top, height: pos.height - 1 }}
                      className="absolute inset-x-0.5 z-0 rounded border border-dashed border-emerald-300 bg-emerald-50/60 text-[10px] text-emerald-700 opacity-60 hover:bg-emerald-100 hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      {pos.height >= 28 ? slotLabel(s.starts_at, s.ends_at, tz) : ""}
                    </button>
                  );
                })}
                {(() => {
                  const active = dayAppts.filter((x) => !isInactive(x.status));
                  const inactive = dayAppts.filter((x) => isInactive(x.status));
                  // Con turnos cancelados/ausentes en el día, se reserva una franja a la derecha para ellos.
                  const split = inactive.length > 0;
                  const activeW = split ? 68 : 100;
                  return (
                    <>
                      {layoutOverlaps(active).map(({ item: a, col, cols }) => {
                        const pos = blockPosition(a, d, tz, grid, PX_PER_HOUR);
                        if (!pos) return null;
                        const movable = !!onMove && (a.status === "pendiente_pago" || a.status === "confirmado");
                        return (
                          <AppointmentBlock
                            key={a.id}
                            appointment={a}
                            name={names[a.contact_id] ?? "Paciente"}
                            tz={tz}
                            onClick={() => onOpen(a)}
                            draggable={movable}
                            onDragStart={(e) => {
                              e.dataTransfer.setData("text/plain", a.id);
                              setDrag({ id: a.id, ms: Date.parse(a.ends_at) - Date.parse(a.starts_at) });
                            }}
                            onDragEnd={() => setDrag(null)}
                            style={{
                              top: pos.top,
                              height: pos.height - 1,
                              left: `calc(${(col / cols) * activeW}% + 2px)`,
                              width: `calc(${activeW / cols}% - 4px)`,
                            }}
                          />
                        );
                      })}
                      {layoutOverlaps(inactive).map(({ item: a, col, cols }) => {
                        const pos = blockPosition(a, d, tz, grid, PX_PER_HOUR);
                        if (!pos) return null;
                        const w = 100 - activeW;
                        return (
                          <AppointmentBlock
                            key={a.id}
                            appointment={a}
                            name={names[a.contact_id] ?? "Paciente"}
                            tz={tz}
                            tag={STATUS_LABEL[a.status]}
                            onClick={() => onOpen(a)}
                            style={{
                              top: pos.top,
                              height: pos.height - 1,
                              left: `calc(${activeW + (col / cols) * w}% + 2px)`,
                              width: `calc(${w / cols}% - 4px)`,
                              opacity: 0.85,
                            }}
                          />
                        );
                      })}
                    </>
                  );
                })()}
              </div>
            );
          })}
          </div>
        </div>
      </div>
    </div>
  );
}
