"use client";

import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronRight, Loader2, X, XCircle } from "lucide-react";
import { getAppointmentProofUrl, setAppointmentStatus, type AppointmentRow } from "@/app/admin/turnos/actions";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { WhatsappButton } from "@/components/admin/whatsapp-button";
import { IntakeView } from "./intake-view";
import { errorMessage } from "./helpers";

export type VerifyItem = { appointment: AppointmentRow; patient: string; whenLabel: string; code?: string; href: string };

/** Comprobante a la vista: lo primero que revisa la doctora es que el pago esté acreditado. */
function ProofPreview({ appointment }: { appointment: AppointmentRow }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const hasProof = !!appointment.payment_proof;
  useEffect(() => {
    if (!hasProof) return;
    let alive = true;
    getAppointmentProofUrl(appointment.id)
      .then((r) => {
        if (!alive) return;
        if (r.ok) setUrl(r.url);
        else setFailed(true);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [appointment.id, hasProof]);

  if (!hasProof) {
    return <p className="rounded-xl border border-dashed border-amber-300 bg-white p-4 text-sm text-amber-900">Este turno no tiene comprobante adjunto. Confirmá el pago solo si lo recibiste por otra vía.</p>;
  }
  const file = appointment.payment_proof?.file ?? "";
  const isPdf = /\.pdf$/i.test(file);
  const check = appointment.payment_proof?.check;
  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100">
        {failed ? (
          <p role="alert" className="p-6 text-center text-sm text-red-700">No se pudo cargar el comprobante. Probá de nuevo.</p>
        ) : !url ? (
          <div className="grid h-56 place-items-center text-neutral-500">
            <Loader2 className="size-6 animate-spin" aria-label="Cargando comprobante" />
          </div>
        ) : isPdf ? (
          <iframe src={url} title="Comprobante de pago" className="h-[28rem] w-full" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- URL firmada temporal de storage; no pasa por el optimizador
          <img src={url} alt="Comprobante de pago del paciente" className="mx-auto max-h-[28rem] w-auto object-contain" />
        )}
      </div>
      {url && (
        <a href={url} target="_blank" rel="noopener noreferrer" className="inline-block text-xs underline">
          Abrir en una pestaña nueva
        </a>
      )}
      {check && (
        <p className={`rounded-lg px-3 py-2 text-sm ${check.status === "verificado" ? "bg-emerald-50 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
          {check.status === "verificado" ? "Revisión automática: parece un comprobante y el destino coincide con tu cuenta." : "Revisión automática: no se pudo verificar, miralo con atención."}
          {check.monto ? ` Monto: ${check.monto}.` : ""}
          {check.fecha ? ` Fecha: ${check.fecha}.` : ""}
        </p>
      )}
      <p className="text-xs text-neutral-500">La revisión automática no reemplaza ver el dinero acreditado en tu cuenta.</p>
    </div>
  );
}

export function VerifyDialog({ item, onClose }: { item: VerifyItem; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const a = item.appointment;
  const v = a.intake?.values ?? {};

  function run(event: "confirmar" | "cancelar") {
    if (event === "cancelar" && !window.confirm("¿Rechazar el comprobante? Se cancela el turno y el horario queda libre.")) return;
    setError(null);
    start(async () => {
      const r = await setAppointmentStatus(a.id, event);
      if (!r.ok) setError(errorMessage(r.error));
      else {
        router.refresh();
        onClose();
      }
    });
  }

  return (
    <AnimatedModal onClose={onClose} label="Verificar solicitud de turno" maxWidth="max-w-2xl">
      {(requestClose) => (
        <div className="max-h-[90vh] space-y-4 overflow-y-auto p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className={`text-xs font-bold uppercase tracking-wide ${a.status === "confirmado" ? "text-emerald-700" : "text-amber-700"}`}>{a.status === "confirmado" ? "Turno confirmado" : "Solicitud de turno a verificar"}</p>
              <h2 className="text-xl font-semibold">{item.patient}</h2>
              <p className="text-sm capitalize text-neutral-600">{item.whenLabel}</p>
            </div>
            <button type="button" onClick={requestClose} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
              <X className="size-5" />
            </button>
          </div>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">1. Comprobante de pago</h3>
            <ProofPreview appointment={a} />
            {a.status === "pendiente_pago" && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={pending}
                onClick={() => run("confirmar")}
                className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 className="size-4" aria-hidden="true" /> Pago acreditado: confirmar turno
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => run("cancelar")}
                className="inline-flex items-center gap-2 rounded-full border border-red-200 px-4 py-2.5 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                <XCircle className="size-4" aria-hidden="true" /> Rechazar
              </button>
            </div>
            )}
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">2. Datos que completó el paciente</h3>
            <dl className="grid gap-x-4 gap-y-1 rounded-xl bg-neutral-50 p-3 text-sm sm:grid-cols-[auto_1fr]">
              <dt className="text-neutral-500">Nombre</dt>
              <dd className="font-medium">{item.patient}</dd>
              {v.whatsapp && (
                <>
                  <dt className="text-neutral-500">WhatsApp</dt>
                  <dd className="flex flex-wrap items-center gap-2 font-medium">
                    {v.whatsapp.replace("+549", "+54 9 ")}
                    <WhatsappButton phone={v.whatsapp} text={`Hola ${item.patient.split(" ")[0]}, te escribo por tu solicitud de turno.`} label="Escribir por WhatsApp" />
                  </dd>
                </>
              )}
              {v.email && (
                <>
                  <dt className="text-neutral-500">Email</dt>
                  <dd className="font-medium">{v.email}</dd>
                </>
              )}
              <dt className="text-neutral-500">Código REPROCANN</dt>
              <dd className="font-medium">{item.code ?? "No informado"}</dd>
            </dl>
            {a.intake ? <IntakeView intake={a.intake} /> : <p className="text-sm italic text-neutral-500">Sin ficha de historia clínica.</p>}
          </section>
        </div>
      )}
    </AnimatedModal>
  );
}

/** Lista de solicitudes con alerta; cada tarjeta abre el detalle completo para verificar y confirmar. */
export function VerifyRequests({ items }: { items: VerifyItem[] }) {
  const [open, setOpen] = useState<VerifyItem | null>(null);
  return (
    <>
      <ul className="space-y-2">
        {items.map((it) => (
          <li key={it.appointment.id}>
            <button
              type="button"
              onClick={() => setOpen(it)}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-amber-300 bg-white px-4 py-3 text-left transition hover:-translate-y-0.5 hover:border-amber-500 hover:shadow-md"
            >
              <span className="min-w-0">
                <span className="block truncate text-base font-semibold">{it.patient}</span>
                <span className="block text-sm capitalize text-neutral-600">{it.whenLabel}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="rounded-full bg-amber-500 px-3 py-1 text-xs font-bold uppercase tracking-wide text-amber-950">Revisar y confirmar</span>
                <ChevronRight className="size-4 text-amber-700" aria-hidden="true" />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {/* En el body: la tarjeta que late usa transform y encerraría el panel «fixed» dentro de sí misma. */}
      {open && createPortal(<VerifyDialog item={open} onClose={() => setOpen(null)} />, document.body)}
    </>
  );
}
