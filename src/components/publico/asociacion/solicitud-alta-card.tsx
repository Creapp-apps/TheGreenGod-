"use client";

import { useEffect, useRef, useState } from "react";
import { Check, FileSignature } from "lucide-react";
import type { DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { prefersReducedMotion } from "@/lib/publico/motion";
import { FirmaStage } from "./firma-stage";

/** Cuánto dura la dispersión de hojas antes de cerrar (igual que al firmar la declaración jurada). */
const LEAVE_MS = 1250;

/**
 * Fila «Solicitud de membresía» del paso Documentos (misma estética que DNI y credencial): se lee y se firma online, con el mismo
 * método que la declaración jurada. Es obligatoria para continuar: `pendiente` marca que la persona intentó seguir sin firmarla.
 * Es un `<li>`: va dentro de la lista de documentos.
 */
export function SolicitudAltaCard({ doc, firmada, pendiente = false, nudge = 0, onSign, title = "Solicitud de membresía", submitLabel = "Firmar solicitud" }: {
  /** Documento que se firma (por defecto la solicitud; también sirve para la declaración jurada). */
  title?: string;
  submitLabel?: string;
  doc: DjDocument;
  firmada: boolean;
  /** Intentó continuar sin firmar. */
  pendiente?: boolean;
  /** Cada vez que sube (cada intento de continuar sin firmar) la fila se acerca a la vista. */
  nudge?: number;
  /** Guarda la firma. `error` ya viene en es-AR para mostrarlo en la hoja. */
  onSign: (firma: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [open, setOpen] = useState(false);
  // Firmada = lo que dice el padre (fuente de verdad: se puede perder la firma guardada) o lo que acaba de firmar acá.
  const [justSigned, setJustSigned] = useState(false);
  // Si el servidor avisa que falta (pendiente), manda eso aunque haya firmado antes.
  const signed = firmada || (justSigned && !pendiente);
  // La firma recién hecha se conserva para mostrarla si vuelve a leer la solicitud (no se pierde ni hay que firmar de nuevo).
  const [saved, setSaved] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (nudge > 0) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [nudge]);
  async function confirm(firma: string) {
    setSubmitting(true);
    setError(null);
    try {
      const r = await onSign(firma);
      if (r.ok) {
        setJustSigned(true);
        setSaved(firma);
        // Las hojas salen volando y se desordenan, igual que al firmar la declaración jurada, y recién después se cierra.
        setLeaving(true);
        setTimeout(() => {
          setOpen(false);
          setLeaving(false);
        }, prefersReducedMotion() ? 150 : LEAVE_MS);
      } else setError(r.error ?? "No pudimos guardar tu firma. Probá de nuevo.");
    } catch {
      setError("No pudimos guardar tu firma. Probá de nuevo.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <li
      ref={ref}
      className={`relative overflow-hidden rounded-2xl border p-3.5 text-left transition-colors sm:p-4 ${signed ? "border-pub-lime/60 bg-pub-lime/[0.07]" : pendiente ? "border-red-400 bg-red-950/30" : "border-dashed border-pub-line-dark bg-pub-night/40"}`}
    >
      <div className="flex items-center gap-3.5">
        <div className="relative size-14 shrink-0">
          <div className={`grid size-14 place-items-center rounded-xl ${signed ? "bg-pub-lime text-pub-night" : "bg-pub-on-night/10 text-pub-on-night"}`}>
            <FileSignature className="size-6" aria-hidden="true" />
          </div>
          {signed && (
            <span className="absolute -bottom-1.5 -right-1.5 grid size-6 place-items-center rounded-full bg-pub-lime text-pub-night ring-2 ring-pub-night">
              <Check className="size-3.5" strokeWidth={3.5} aria-hidden="true" />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-pub-on-night">{title}</p>
          <p className={`text-sm leading-snug ${signed ? "text-pub-lime" : "text-pub-on-night-dim"}`}>
            {signed ? "Firmada" : "Leela completa y firmala acá mismo. Es obligatoria para seguir."}
          </p>
          {pendiente && !signed && (
            <p role="alert" className="mt-1 text-sm font-medium text-red-300">
              {title === "Solicitud de membresía" ? "Firmá la solicitud de membresía para continuar." : "Firmá el documento para continuar."}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setOpen(true);
          }}
          className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime ${signed ? "border border-pub-line-dark text-pub-on-night-dim hover:text-pub-on-night" : "bg-pub-lime text-pub-night hover:brightness-95"}`}
        >
          {signed ? "Volver a leer" : "Ver y firmar"}
        </button>
      </div>
      {open && (
        <FirmaStage
          doc={doc}
          submitting={submitting}
          leaving={leaving}
          signed={signed}
          savedFirma={saved}
          error={error}
          onBack={() => setOpen(false)}
          onConfirm={confirm}
          labels={{ aria: `${title}: lectura y firma`, submit: submitLabel, submitting: "Guardando…", lastStep: "Confirmá", signHint: "Firmá en el recuadro para poder confirmar." }}
        />
      )}
    </li>
  );
}
