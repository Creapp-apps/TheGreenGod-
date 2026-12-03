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
        "absolute z-10 overflow-hidden rounded-md border px-1.5 py-0.5 text-left text-xs shadow-sm transition-shadow hover:shadow-md",
        draggable && "cursor-grab active:cursor-grabbing",
        STATUS_STYLE[appointment.status],
      )}
    >
      <span className="font-medium">{formatTime(appointment.starts_at, tz)}</span> <span>{name}</span>
      {tag && <span className="ml-1 rounded bg-white/70 px-1 text-[10px] font-semibold uppercase">{tag}</span>}
      {origin && <span className="ml-1 rounded bg-white/60 px-1 text-[10px] font-medium">{origin.label}</span>}
    </button>
  );
}
