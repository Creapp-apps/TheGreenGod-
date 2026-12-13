"use client";

import { SuccessModal } from "@/components/admin/ui/success-modal";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  advanceCaseStatus,
  resendTermsNotice,
  updateCaseDetails,
} from "@/app/admin/expedientes/actions";
import { nextCaseStatus } from "@/lib/expedientes/status";
import type { CaseEvent, CaseStatus, ReprocannCase } from "@/lib/expedientes/types";
import { isSafeHttpUrl } from "@/lib/turnos/url";
import { DatePicker } from "@/components/admin/ui/date-picker";

const EVENTS: { event: CaseEvent; label: string; danger?: boolean }[] = [
  { event: "avanzar", label: "Avanzar" },
  { event: "rechazar", label: "Rechazar", danger: true },
  { event: "vencer", label: "Marcar vencido", danger: true },
];

function allowedEvents(status: CaseStatus) {
  return EVENTS.filter(({ event }) => {
    try {
      nextCaseStatus(status, event);
      return true;
    } catch {
      return false;
    }
  });
}

const ERRORS: Record<string, string> = {
  url_invalida: "La URL de la credencial no es válida.",
  transicion_invalida: "Ese cambio de estado no está permitido.",
  no_autorizado: "Tu sesión expiró. Volvé a iniciar sesión.",
  no_encontrado: "No encontramos el expediente.",
  no_enviado: "No pudimos enviar el aviso (sin mail ni WhatsApp disponibles). Contactá a la persona a mano.",
};

const input =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900";

export function CaseActions({ c }: { c: ReprocannCase }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [f, setF] = useState({
    codigo_vinculacion: c.codigo_vinculacion ?? "",
    approved_at: c.approved_at?.slice(0, 10) ?? "",
    expires_at: c.expires_at?.slice(0, 10) ?? "",
    credential_url: c.credential_url ?? "",
    notes: c.notes ?? "",
    rejection_reason: c.rejection_reason ?? "",
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF((p) => ({ ...p, [k]: e.target.value }));

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, isSave = false) => {
    setError(null);
    setSaved(false);
    start(async () => {
      const res = await fn();
      if (!res.ok) {
        setError(ERRORS[res.error ?? ""] ?? "No pudimos completar la acción. Probá de nuevo.");
        return;
      }
      if (isSave) setSaved(true);
      router.refresh();
    });
  };

  const allowed = allowedEvents(c.status);
  const urlOk = f.credential_url.trim() !== "" && isSafeHttpUrl(f.credential_url);

  return (
    <div className="space-y-6">
      {c.status === "consentimiento" && (
        <div role="note" className="space-y-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-amber-950">
          <p className="font-semibold">Falta que la persona acepte los términos en su cuenta de REPROCANN</p>
          <p className="text-sm">
            El trámite no avanza hasta que lo haga ella: entra a REPROCANN, va a «Mis trámites», toca el ojo azul, baja hasta el final y acepta los términos y condiciones. Se le avisó por mail y WhatsApp, y se le recuerda a las 24 y 72 horas.
            Cuando confirme, tocá «Ya aceptó los términos».
          </p>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setError(null);
              start(async () => {
                const r = await resendTermsNotice(c.id);
                if (!r.ok) return setError(ERRORS[r.error ?? ""] ?? "No pudimos enviar el aviso.");
                setNotice(r.email && r.whatsapp ? "Aviso enviado por mail y WhatsApp." : r.email ? "Aviso enviado por mail (WhatsApp no disponible)." : "Aviso enviado por WhatsApp (mail no disponible).");
                router.refresh();
              });
            }}
            className="rounded-md border border-amber-600 bg-white px-3 py-2 text-sm font-medium hover:bg-amber-100 disabled:opacity-50"
          >
            Reenviar aviso
          </button>
          {notice && <p className="text-sm font-medium">{notice}</p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {allowed.length === 0 && (
          <p className="text-sm text-neutral-500">Este expediente no admite más cambios de estado.</p>
        )}
        {allowed.map(({ event, label, danger }) => (
          <button
            key={event}
            type="button"
            disabled={pending}
            onClick={() => run(() => advanceCaseStatus(c.id, event))}
            className={
              danger
                ? "rounded-md border border-red-300 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                : "rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
            }
          >
            {c.status === "consentimiento" && event === "avanzar" ? "Ya aceptó los términos" : label}
          </button>
        ))}
      </div>

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () =>
              updateCaseDetails(c.id, {
                codigo_vinculacion: f.codigo_vinculacion,
                approved_at: f.approved_at,
                expires_at: f.expires_at,
                credential_url: f.credential_url,
                notes: f.notes,
                rejection_reason: f.rejection_reason,
              }),
            true,
          );
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600">Código de vinculación</span>
            <input className={input} value={f.codigo_vinculacion} onChange={set("codigo_vinculacion")} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600">Aprobado el</span>
            <DatePicker value={f.approved_at} onChange={(v) => setF((x) => ({ ...x, approved_at: v }))} aria-label="Aprobado el" />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600">Vence el</span>
            <DatePicker value={f.expires_at} onChange={(v) => setF((x) => ({ ...x, expires_at: v }))} aria-label="Vence el" />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600">URL de la credencial</span>
            <input className={input} value={f.credential_url} onChange={set("credential_url")} />
            {f.credential_url.trim() !== "" &&
              (urlOk ? (
                <a
                  href={f.credential_url.trim()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-xs text-blue-700 hover:underline"
                >
                  Abrir credencial
                </a>
              ) : (
                <span className="block text-xs text-red-600">No es una URL http(s) válida.</span>
              ))}
          </label>
        </div>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-neutral-600">Motivo de rechazo</span>
          <textarea rows={2} className={input} value={f.rejection_reason} onChange={set("rejection_reason")} />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-neutral-600">Notas</span>
          <textarea rows={3} className={input} value={f.notes} onChange={set("notes")} />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <SuccessModal open={saved} onClose={() => setSaved(false)} message="¡Cambios guardados!" />
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
        >
          Guardar cambios
        </button>
      </form>
    </div>
  );
}
