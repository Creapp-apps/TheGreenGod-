"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import type { AppointmentRow } from "@/app/admin/turnos/actions";
import { AppointmentActions } from "./appointment-actions";
import { formatDay, formatTime, originBadge, STATUS_LABEL } from "./helpers";

export function AppointmentPopover({
  appointment,
  tz,
  patient,
  isAdmin,
  onClose,
  onRemoved,
}: {
  appointment: AppointmentRow;
  tz: string;
  patient: string;
  isAdmin: boolean;
  onClose: () => void;
  onRemoved: (id: string) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const origin = originBadge(appointment.origin);
  return (
    <div
      className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/30 p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div role="dialog" aria-modal="true" className="mt-20 w-full max-w-md space-y-3 rounded-lg bg-white p-4 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{patient}</h2>
            <p className="text-sm text-neutral-600">
              <span className="capitalize">{formatDay(appointment.starts_at, tz)}</span> ·{" "}
              {formatTime(appointment.starts_at, tz)} - {formatTime(appointment.ends_at, tz)}
            </p>
            <div className="mt-1 flex gap-2 text-xs">
              <span className="rounded-full bg-neutral-100 px-2 py-0.5">{STATUS_LABEL[appointment.status]}</span>
              {origin && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-900">{origin.label}</span>
              )}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>
        <AppointmentActions
          appointment={appointment}
          tz={tz}
          patient={patient}
          isAdmin={isAdmin}
          onRemoved={onRemoved}
        />
      </div>
    </div>
  );
}
