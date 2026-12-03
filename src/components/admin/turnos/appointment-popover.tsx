"use client";

import { useEffect, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import type { AppointmentRow } from "@/app/admin/turnos/actions";
import { AppointmentActions } from "./appointment-actions";
import { formatDay, formatTime, originBadge, STATUS_LABEL } from "./helpers";

export function AppointmentPopover({
  appointment,
  tz,
  patient,
  code,
  isAdmin,
  canManage = true,
  onClose,
  onRemoved,
}: {
  appointment: AppointmentRow;
  tz: string;
  patient: string;
  /** Código de vinculación REPROCANN del paciente, si lo informó. */
  code?: string;
  isAdmin: boolean;
  canManage?: boolean;
  onClose: () => void;
  onRemoved: (id: string) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* sin permiso de portapapeles: el código queda visible para copiarlo a mano */
    }
  }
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
        <div className="flex items-center gap-2 rounded-md bg-neutral-50 px-3 py-2 text-sm">
          <span className="text-neutral-600">Código de vinculación:</span>
          {code ? (
            <>
              <strong className="select-all tracking-wide">{code}</strong>
              <button
                type="button"
                onClick={() => void copy()}
                className="ml-auto inline-flex items-center gap-1 rounded-md border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100"
              >
                {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
                {copied ? "Copiado" : "Copiar"}
              </button>
            </>
          ) : (
            <span className="text-neutral-500">No informado</span>
          )}
        </div>
        <AppointmentActions
          appointment={appointment}
          tz={tz}
          patient={patient}
          isAdmin={isAdmin}
          canManage={canManage}
          onRemoved={onRemoved}
        />
      </div>
    </div>
  );
}
