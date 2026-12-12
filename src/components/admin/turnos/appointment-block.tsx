"use client";

import type { CSSProperties } from "react";
import type { AppointmentRow } from "@/app/admin/turnos/actions";
import { cn } from "@/lib/utils";
import { STATUS_STYLE } from "./calendar-math";
import { formatTime, originBadge } from "./helpers";

export function AppointmentBlock({
  appointment,
  name,
  tz,
  style,
  onClick,
  draggable = false,
  tag,
  onDragStart,
  onDragEnd,
}: {
  appointment: AppointmentRow;
  name: string;
  tz: string;
  style: CSSProperties;
  onClick: () => void;
  draggable?: boolean;
  /** Etiqueta corta (p. ej. "Cancelado") para turnos inactivos. */
  tag?: string;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: () => void;
}) {
  const origin = originBadge(appointment.origin);
  return (
    <button
      type="button"
      onClick={onClick}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      style={style}
      title={`${formatTime(appointment.starts_at, tz)} · ${name}`}
      className={cn(
        "absolute z-10 flex flex-col overflow-hidden rounded-md border px-1.5 py-1 text-left text-xs leading-tight shadow-md transition-shadow hover:shadow-lg",
        draggable && "cursor-grab active:cursor-grabbing",
        appointment.status === "pendiente_pago" && "tgg-breathe-amber",
        STATUS_STYLE[appointment.status],
      )}
    >
      <span className="flex min-w-0 items-center gap-1">
        <span className="shrink-0 text-[13px] font-bold tabular-nums">{formatTime(appointment.starts_at, tz)}</span>
        {tag ? (
          <span className="truncate rounded bg-white/70 px-1 text-[10px] font-semibold uppercase">{tag}</span>
        ) : appointment.status === "pendiente_pago" ? (
          <span className="truncate rounded bg-amber-950 px-1 text-[10px] font-bold uppercase text-amber-100">Verificar</span>
        ) : origin ? (
          <span className="truncate rounded bg-white/25 px-1 text-[10px] font-medium">{origin.label}</span>
        ) : null}
      </span>
      <span className="mt-0.5 line-clamp-2 min-w-0 break-words font-semibold">{name}</span>
    </button>
  );
}
