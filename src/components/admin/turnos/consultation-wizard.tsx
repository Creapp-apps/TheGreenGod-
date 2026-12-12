"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Loader2, Video } from "lucide-react";
import { saveConsultation } from "@/app/admin/turnos/consulta-actions";
import { CONSULT_STEPS, missingInStep, type ConsultField, type ConsultValues } from "@/lib/turnos/consultation";
import type { Intake } from "@/lib/turnos/intake";
import { isSafeHttpUrl } from "@/lib/turnos/url";
import { IntakeView } from "./intake-view";

const input = "w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-base outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20";

const ERRORS: Record<string, string> = {
  datos_invalidos: "Faltan completar datos obligatorios.",
  no_autorizado: "No tenés permiso sobre este turno.",
  no_encontrado: "No encontramos el turno.",
  transicion_invalida: "Este turno ya no se puede atender.",
  migracion_pendiente: "Falta aplicar la migración 0075 en la base de datos.",
  error: "No se pudo guardar. Probá de nuevo.",
};

function Field({ f, value, onChange, invalid }: { f: ConsultField; value: string; onChange: (v: string) => void; invalid: boolean }) {
  const id = `c-${f.id}`;
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-base font-semibold text-neutral-900">
        {f.label}
        {f.required && <span className="text-red-600"> *</span>}
      </label>
      {f.help && <p className="text-sm text-neutral-500">{f.help}</p>}
      {f.kind === "textarea" && <textarea id={id} rows={4} maxLength={f.max} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined} className={`${input} resize-y`} />}
      {f.kind === "text" && <input id={id} type="text" maxLength={f.max} placeholder={f.placeholder} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined} className={input} />}
      {f.kind === "choice" && (
        <div id={id} role="radiogroup" aria-label={f.label} className="flex flex-wrap gap-2">
          {f.options?.map((o) => {
            const on = value === o;
            return (
              <button
                key={o}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onChange(on ? "" : o)}
                className={`rounded-full border px-4 py-2 text-sm font-medium transition ${on ? "border-emerald-700 bg-emerald-600 text-white" : "border-neutral-300 bg-white hover:border-emerald-500 hover:bg-emerald-50"}`}
              >
                {o}
              </button>
            );
          })}
        </div>
      )}
      {f.kind === "scale10" && (
        <div id={id} role="radiogroup" aria-label={f.label} className="flex flex-wrap gap-1.5">
          {Array.from({ length: 11 }, (_, n) => String(n)).map((n) => {
            const on = value === n;
            return (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onChange(on ? "" : n)}
                className={`size-11 rounded-full border text-sm font-semibold tabular-nums transition ${on ? "border-emerald-700 bg-emerald-600 text-white" : "border-neutral-300 bg-white hover:border-emerald-500 hover:bg-emerald-50"}`}
              >
                {n}
              </button>
            );
          })}
        </div>
      )}
      {f.kind === "scale100" && (
        <div className="flex items-center gap-4">
          <input id={id} type="range" min={0} max={100} step={5} value={value || "50"} onChange={(e) => onChange(e.target.value)} className="h-2 w-full cursor-pointer accent-emerald-600" />
          <span className="w-16 shrink-0 rounded-full bg-emerald-600 py-1 text-center text-sm font-bold tabular-nums text-white">{value || "—"}</span>
        </div>
      )}
    </div>
  );
}

/** Asistente de la consulta: un paso por pantalla, borrador guardado en cada avance, y al final marca el turno como atendido. */
export function ConsultationWizard({
  appointmentId,
  patient,
  whenLabel,
  meetingUrl,
  intake,
  initial,
  alreadyDone,
}: {
  appointmentId: string;
  patient: string;
  whenLabel: string;
  meetingUrl: string | null;
  intake: Intake | null;
  initial: ConsultValues;
  alreadyDone: boolean;
}) {
  const reduce = useReducedMotion();
  const [values, setValues] = useState<ConsultValues>(initial);
  const [i, setI] = useState(0);
  const [dir, setDir] = useState(1);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState<{ imported: boolean } | null>(null);
  const [pending, start] = useTransition();
  const step = CONSULT_STEPS[i];
  const last = i === CONSULT_STEPS.length - 1;
  const missing = missingInStep(step, values);

  function go(to: number) {
    setDir(to > i ? 1 : -1);
    setShowErrors(false);
    setI(to);
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  }

  function next() {
    if (missing.length) return setShowErrors(true);
    setError(null);
    start(async () => {
      const r = await saveConsultation(appointmentId, values, last);
      if (!r.ok) return setError(ERRORS[r.error] ?? ERRORS.error);
      if (last) setFinished({ imported: !!r.imported });
      else go(i + 1);
    });
  }

  if (finished) {
    return (
      <div className="mx-auto max-w-xl space-y-4 rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-8 text-center">
        <CheckCircle2 className="mx-auto size-14 text-emerald-600" aria-hidden="true" />
        <h1 className="text-2xl font-bold text-emerald-950">Consulta finalizada</h1>
        <p className="text-emerald-900">
          Guardamos la consulta de <strong>{patient}</strong> y el turno quedó como atendido.
          {finished.imported ? " También se volcó a su admisión clínica." : " Cuando la persona pase a ser socia, se vuelca sola a su admisión clínica."}
        </p>
        <Link href="/admin/turnos" className="inline-block rounded-full bg-emerald-600 px-6 py-2.5 font-semibold text-white hover:bg-emerald-700">
          Volver a turnos
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/admin/turnos" className="inline-flex items-center gap-1 text-sm text-neutral-500 hover:text-neutral-900">
            <ArrowLeft className="size-4" aria-hidden="true" /> Volver a turnos
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Consulta de {patient}</h1>
          <p className="text-sm capitalize text-neutral-600">{whenLabel}{alreadyDone ? " · ya atendida" : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {meetingUrl && isSafeHttpUrl(meetingUrl) && (
            <a href={meetingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-full border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-50">
              <Video className="size-4" aria-hidden="true" /> Videollamada
            </a>
          )}
          {intake && <IntakeView intake={intake} />}
        </div>
      </div>

      <nav aria-label="Pasos de la consulta" className="flex items-center gap-1.5">
        {CONSULT_STEPS.map((s, n) => (
          <button
            key={s.id}
            type="button"
            onClick={() => n < i && go(n)}
            disabled={n > i}
            aria-label={`Paso ${n + 1}: ${s.title}`}
            aria-current={n === i ? "step" : undefined}
            className="group flex flex-1 flex-col gap-1.5 text-left disabled:cursor-default"
          >
            <span className={`h-1.5 rounded-full transition-colors duration-500 ${n < i ? "bg-emerald-600" : n === i ? "bg-emerald-400" : "bg-neutral-200"}`} />
            <span className={`hidden truncate text-xs sm:block ${n === i ? "font-semibold text-neutral-900" : "text-neutral-500"}`}>{s.title}</span>
          </button>
        ))}
      </nav>

      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <motion.div
            key={step.id}
            custom={dir}
            initial={reduce ? false : { opacity: 0, x: 40 * dir }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? undefined : { opacity: 0, x: -40 * dir }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-6"
          >
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                Paso {i + 1} de {CONSULT_STEPS.length}
              </p>
              <h2 className="text-xl font-semibold">{step.title}</h2>
              <p className="text-sm text-neutral-500">{step.intro}</p>
            </div>
            {step.fields.map((f) => (
              <Field key={f.id} f={f} value={values[f.id] ?? ""} onChange={(v) => setValues((p) => ({ ...p, [f.id]: v }))} invalid={showErrors && missing.includes(f.id)} />
            ))}
          </motion.div>
        </AnimatePresence>
        {showErrors && missing.length > 0 && (
          <p role="alert" className="mt-4 text-sm text-red-600">
            Completá los campos marcados con * para seguir.
          </p>
        )}
        {error && (
          <p role="alert" className="mt-4 text-sm text-red-600">
            {error}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => go(i - 1)} disabled={i === 0 || pending} className="inline-flex items-center gap-2 rounded-full border border-neutral-300 px-5 py-2.5 text-sm font-medium hover:bg-neutral-50 disabled:opacity-40">
          <ArrowLeft className="size-4" aria-hidden="true" /> Anterior
        </button>
        <button type="button" onClick={next} disabled={pending} className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : last ? <Check className="size-4" aria-hidden="true" /> : null}
          {last ? "Finalizar consulta" : "Siguiente"}
          {!last && !pending && <ArrowRight className="size-4" aria-hidden="true" />}
        </button>
      </div>
      <p className="text-center text-xs text-neutral-500">Cada vez que avanzás se guarda un borrador. Datos de salud: secreto profesional.</p>
    </div>
  );
}
