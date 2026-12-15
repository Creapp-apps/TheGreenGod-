"use client";

import { AlertOctagon, AlertTriangle, CheckCheck, Info } from "lucide-react";
import type { Conflict } from "@/lib/socios/cross-check";

const STEP_LABEL: Record<Conflict["step"], string> = { personales: "Datos personales", domicilio: "Domicilio", reprocann: "REPROCANN", clinica: "Información clínica" };

/**
 * Verificación cruzada: lo que no cierra entre el legajo y los documentos leídos. No bloquea; una persona revisa cada dato y lo
 * corrige (si fue un error de lectura) o lo da por verificado.
 */
export function CrossCheckPanel({
  conflicts,
  verified,
  onApply,
  onAck,
  onGoto,
}: {
  conflicts: Conflict[];
  verified: number;
  onApply: (path: string, value: string) => void;
  onAck: (id: string) => void;
  onGoto: (step: Conflict["step"]) => void;
}) {
  const infos = conflicts.filter((c) => c.severity === "info");
  conflicts = conflicts.filter((c) => c.severity !== "info");
  const notes = infos.map((c) => (
    <div key={c.id} className="space-y-1.5 rounded-xl border border-sky-200 bg-sky-50/60 p-3">
      <p className="flex items-center gap-1.5 text-sm font-medium text-sky-900"><Info className="size-4 shrink-0" aria-hidden /> {c.message}</p>
      <ul className="space-y-0.5 text-sm">
        {c.values.map((v) => <li key={v.source} className="flex flex-wrap gap-2"><span className="w-56 shrink-0 text-xs text-neutral-500">{v.label}</span><span className="min-w-0 flex-1 break-words">{v.value}</span></li>)}
      </ul>
      <button type="button" onClick={() => onAck(c.id)} className="rounded-md border border-sky-300 bg-white px-2.5 py-1 text-xs hover:bg-sky-50">Continuar</button>
    </div>
  ));
  if (conflicts.length === 0) {
    if (notes.length) return <div className="space-y-2">{notes}</div>;
    return verified > 0 ? (
      <p className="flex items-center gap-1.5 text-sm text-emerald-700"><CheckCheck className="size-4" aria-hidden /> Datos cruzados: {verified} {verified === 1 ? "dato verificado" : "datos verificados"} por una persona, sin otras incongruencias.</p>
    ) : null;
  }
  const alertas = conflicts.filter((c) => c.severity === "alerta").length;
  return (
    <div className="space-y-2">
    {notes}
    <section aria-label="Verificación de datos" className={`space-y-3 rounded-xl border p-4 ${alertas ? "border-red-300 bg-red-50/60" : "border-amber-300 bg-amber-50/60"}`}>
      <div className="flex items-start gap-2">
        {alertas ? <AlertOctagon className="mt-0.5 size-5 shrink-0 text-red-600" aria-hidden /> : <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600" aria-hidden />}
        <div>
          <h3 className="text-sm font-semibold text-neutral-900">{conflicts.length === 1 ? "1 dato para verificar" : `${conflicts.length} datos para verificar`}</h3>
          <p className="text-xs text-neutral-600">Los datos cargados y los leídos de los documentos no coinciden del todo. Puede ser un error de lectura: revisá el documento y elegí el valor correcto.</p>
        </div>
      </div>
      <ul className="space-y-2">
        {conflicts.map((c) => (
          <li key={c.id} className="rounded-lg border border-neutral-200 bg-white p-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${c.severity === "alerta" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>{c.severity === "alerta" ? "Alerta" : "Dudoso"}</span>
              <strong>{c.label}</strong>
              <button type="button" onClick={() => onGoto(c.step)} className="ml-auto text-xs text-neutral-500 underline hover:text-neutral-800">Ir a {STEP_LABEL[c.step]}</button>
            </div>
            <p className="mt-1 text-xs text-neutral-600">{c.message}</p>
            <ul className="mt-2 space-y-1">
              {c.values.map((v) => (
                <li key={v.source} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="w-44 shrink-0 text-xs text-neutral-500">{v.label}</span>
                  <span className="min-w-0 flex-1 break-words font-medium">{v.value}</span>
                  {v.apply && v.source !== "legajo" ? <button type="button" onClick={() => onApply(v.apply!, v.raw ?? v.value)} className="rounded-md border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-50">Usar este</button> : null}
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => onAck(c.id)} className="mt-2 rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-50">Verificado: está bien así</button>
          </li>
        ))}
      </ul>
    </section>
    </div>
  );
}
