"use client";

import { useEffect, useRef, useState } from "react";
import { Check, FileSignature } from "lucide-react";
import type { DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { FirmaStage } from "./firma-stage";

/**
 * Tarjeta de la «Solicitud de membresía» dentro del paso Documentos: se lee y se firma online (mismo método que la declaración jurada).
 * Es obligatoria para continuar: `pendiente` marca que la persona intentó seguir sin firmarla.
 */
export function SolicitudAltaCard({ doc, firmada, pendiente = false, nudge = 0, onSign }: {
  doc: DjDocument;
  firmada: boolean;
  /** Intentó continuar sin firmar. */
  pendiente?: boolean;
  /** Cada vez que sube (cada intento de continuar sin firmar) la tarjeta se acerca a la vista. */
  nudge?: number;
  /** Guarda la firma. `error` ya viene en es-AR para mostrarlo en la hoja. */
  onSign: (firma: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [open, setOpen] = useState(false);
  const [signed, setSigned] = useState(firmada);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (nudge > 0) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [nudge]);

  async function confirm(firma: string) {
    setSubmitting(true);
    setError(null);
    try {
      const r = await onSign(firma);
      if (r.ok) {
        setSigned(true);
        setOpen(false);
      } else setError(r.error ?? "No pudimos guardar tu firma. Probá de nuevo.");
    } catch {
      setError("No pudimos guardar tu firma. Probá de nuevo.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div ref={ref} className={`mb-5 rounded-2xl border p-4 text-left sm:p-5 ${signed ? "border-pub-lime/60 bg-pub-lime/5" : pendiente ? "border-red-400 bg-red-950/30" : "border-pub-line-dark bg-pub-on-night/5"}`}>
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-full ${signed ? "bg-pub-lime text-pub-night" : "border border-pub-line-dark text-pub-lime"}`}>
          {signed ? <Check className="size-5" strokeWidth={3} aria-hidden="true" /> : <FileSignature className="size-5" aria-hidden="true" />}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-pub-on-night">Solicitud de membresía</h3>
          <p className="mt-1 text-sm text-pub-on-night-dim">
            {signed ? "Firmada. Si querés, podés volver a leerla." : "Leela completa y firmala acá mismo. Es obligatoria para seguir."}
          </p>
          {signed && <p className="mt-1 text-xs font-semibold uppercase tracking-widest text-pub-lime">Firmada</p>}
          {pendiente && !signed && (
            <p role="alert" className="mt-2 text-sm font-medium text-red-300">
              Firmá la solicitud de membresía para continuar.
            </p>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        className={`mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-md px-6 text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime sm:w-auto ${signed ? "border border-pub-line-dark text-pub-on-night hover:border-pub-lime" : "bg-pub-lime text-pub-night hover:brightness-95"}`}
      >
        {signed ? "Volver a leer" : "Leer y firmar"}
      </button>
      {open && (
        <FirmaStage
          doc={doc}
          submitting={submitting}
          leaving={false}
          error={error}
          onBack={() => setOpen(false)}
          onConfirm={confirm}
          labels={{ aria: "Solicitud de membresía: lectura y firma", submit: "Firmar solicitud", submitting: "Guardando…", lastStep: "Confirmá", signHint: "Firmá en el recuadro para poder confirmar." }}
        />
      )}
    </div>
  );
}
