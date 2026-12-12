"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Copy, Paperclip, Stethoscope, X } from "lucide-react";
import { getAppointmentProofUrl, setAppointmentStatus, type AppointmentRow } from "@/app/admin/turnos/actions";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { IntakeView } from "./intake-view";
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
  const [proofError, setProofError] = useState(false);
  async function openProof() {
    setProofError(false);
    const r = await getAppointmentProofUrl(appointment.id);
    if (r.ok) window.open(r.url, "_blank", "noopener,noreferrer");
    else setProofError(true);
  }
  const router = useRouter();
  const [rejecting, setRejecting] = useState(false);
  async function rejectProof() {
    if (!window.confirm("¿Rechazar el comprobante? Se cancela el turno y el horario queda libre.")) return;
    setRejecting(true);
    const r = await setAppointmentStatus(appointment.id, "cancelar");
    setRejecting(false);
    if (r.ok) {
      router.refresh();
      onClose();
    } else setProofError(true);
  }
  const check = appointment.payment_proof?.check;
  const origin = originBadge(appointment.origin);
  return (
    <AnimatedModal onClose={onClose} label="Detalle del turno" maxWidth="max-w-md">
      {(requestClose) => (
      <div className="space-y-3 p-4">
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
          <button type="button" onClick={requestClose} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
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
        {appointment.payment_proof && (
          <div className="space-y-2 rounded-md bg-neutral-50 px-3 py-2 text-sm">
            <div className="flex items-center gap-2">
              <span className="text-neutral-600">Comprobante de pago:</span>
              <button
                type="button"
                onClick={() => void openProof()}
                className="ml-auto inline-flex items-center gap-1 rounded-md border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100"
              >
                <Paperclip className="size-3" /> Ver comprobante
              </button>
            </div>
            {check && (
              <p className={`text-xs ${check.status === "verificado" ? "text-emerald-700" : "text-amber-700"}`}>
                {check.status === "verificado"
                  ? "Verificado automáticamente: es un comprobante y el destino coincide con tu cuenta."
                  : "Sin verificar: revisalo a mano y confirmá la plata en tu banco."}
                {check.monto ? ` Monto: ${check.monto}.` : ""}
                {check.fecha ? ` Fecha: ${check.fecha}.` : ""}
              </p>
            )}
            <p className="text-xs text-neutral-500">La revisión automática no reemplaza ver el dinero acreditado en tu cuenta.</p>
            {canManage && appointment.status === "pendiente_pago" && (
              <button
                type="button"
                disabled={rejecting}
                onClick={() => void rejectProof()}
                className="rounded-md border border-red-200 px-2 py-1 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                Rechazar comprobante
              </button>
            )}
            {proofError && <span role="alert" className="block text-xs text-red-600">No se pudo completar la acción.</span>}
          </div>
        )}
        {(appointment.status === "confirmado" || appointment.status === "atendido") && (
          <Link
            href={`/admin/turnos/${appointment.id}/consulta`}
            className="flex items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-base font-semibold text-white shadow-md hover:bg-emerald-700"
          >
            <Stethoscope className="size-5" aria-hidden="true" />
            {appointment.status === "atendido" ? "Ver consulta" : appointment.consultation ? "Continuar consulta" : "Comenzar consulta"}
          </Link>
        )}
        {appointment.intake && <IntakeView intake={appointment.intake} />}
        <AppointmentActions
          appointment={appointment}
          tz={tz}
          patient={patient}
          isAdmin={isAdmin}
          canManage={canManage}
          onRemoved={onRemoved}
        />
      </div>
      )}
    </AnimatedModal>
  );
}
