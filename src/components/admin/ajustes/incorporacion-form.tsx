"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { savePlan } from "@/app/admin/ajustes/incorporacion/actions";
import { PLAN_LIMITS, renderMensaje, type IncorporacionPlan, type VencimientosDias } from "@/lib/incorporacion/plan";

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";

function Field({ label, hint, error, required, children }: { label: string; hint?: string; error?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="flex items-center gap-2 text-xs font-medium text-neutral-600">
        {label}
        {required && <span className="rounded-full bg-red-50 px-1.5 text-[10px] font-semibold uppercase leading-4 tracking-wide text-red-700">Obligatorio</span>}
      </span>
      {children}
      {hint && !error && <span className="block text-xs text-neutral-500">{hint}</span>}
      {error && <span className="block text-xs text-red-600">{error}</span>}
    </label>
  );
}

const STEP_LABELS: { key: keyof VencimientosDias; label: string }[] = [
  { key: "por_contactar", label: "Por contactar" },
  { key: "contactada", label: "Contactada" },
  { key: "condiciones_aceptadas", label: "Condiciones aceptadas" },
  { key: "alta_pagada", label: "Alta pagada" },
];

const toMonto = (s: string): number | null => {
  const n = Number(s.replace(/\./g, "").replace(",", "."));
  return s.trim() === "" || !Number.isFinite(n) ? null : n;
};

export function IncorporacionForm({ defaultValues }: { defaultValues: IncorporacionPlan }) {
  const [v, setV] = useState<IncorporacionPlan>(defaultValues);
  const [alta, setAlta] = useState(defaultValues.alta_monto?.toString() ?? "");
  const [expensa, setExpensa] = useState(defaultValues.expensa_monto?.toString() ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const plan: IncorporacionPlan = { ...v, alta_monto: toMonto(alta), expensa_monto: toMonto(expensa) };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    start(async () => {
      const res = await savePlan(plan);
      setErrors(res.fieldErrors ?? {});
      setMsg(
        res.ok
          ? { ok: true, text: "Guardado. El tablero de Incorporación ya usa este plan." }
          : { ok: false, text: res.error === "error_guardar" ? "No pudimos guardar. Probá de nuevo." : "Revisá los campos marcados." },
      );
    });
  };

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <section className="grid gap-4 sm:grid-cols-3">
        <Field label="Alta de asociación ($)" hint="Se cobra una sola vez. Ej. 40000" error={errors.alta_monto} required>
          <input className={input} inputMode="decimal" value={alta} onChange={(e) => setAlta(e.target.value)} />
        </Field>
        <Field label="Expensa ($)" hint="Ej. 60000" error={errors.expensa_monto} required>
          <input className={input} inputMode="decimal" value={expensa} onChange={(e) => setExpensa(e.target.value)} />
        </Field>
        <Field label="Período de la expensa">
          <select
            className={input}
            value={v.expensa_periodo}
            onChange={(e) => setV((c) => ({ ...c, expensa_periodo: e.target.value === "anual" ? "anual" : "mensual" }))}
          >
            <option value="mensual">Mensual</option>
            <option value="anual">Anual</option>
          </select>
        </Field>
      </section>

      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={v.alta_descontable}
          onChange={(e) => setV((c) => ({ ...c, alta_descontable: e.target.checked }))}
        />
        <span>
          El alta se descuenta de la primera expensa
          <span className="block text-xs text-neutral-500">
            Se avisa en el mensaje de condiciones. En esta versión el descuento se aplica a mano al cobrar la expensa.
          </span>
        </span>
      </label>

      <section className="space-y-2">
        <h3 className="text-xs font-medium text-neutral-600">Días para avanzar cada paso (antes de marcarlo como vencido)</h3>
        <div className="grid gap-4 sm:grid-cols-4">
          {STEP_LABELS.map(({ key, label }) => (
            <Field key={key} label={label} error={errors[`vencimientos_dias.${key}`]}>
              <input
                className={input}
                type="number"
                min={PLAN_LIMITS.diasMin}
                max={PLAN_LIMITS.diasMax}
                value={v.vencimientos_dias[key]}
                onChange={(e) =>
                  setV((c) => ({ ...c, vencimientos_dias: { ...c.vencimientos_dias, [key]: Number(e.target.value) } }))
                }
              />
            </Field>
          ))}
        </div>
      </section>

      <Field
        label="Mensaje de condiciones"
        hint="Usá {nombre}, {alta}, {expensa} y {descuento}. Se completa solo con los datos de cada persona."
        error={errors.mensaje}
      >
        <textarea
          className={input}
          rows={8}
          value={v.mensaje}
          onChange={(e) => setV((c) => ({ ...c, mensaje: e.target.value }))}
          maxLength={PLAN_LIMITS.mensaje}
        />
      </Field>

      <section className="space-y-1">
        <h3 className="text-xs font-medium text-neutral-600">Así lo recibe la persona</h3>
        <pre className="whitespace-pre-wrap rounded-md border border-neutral-200 bg-neutral-50 p-3 text-sm font-sans">
          {renderMensaje(plan, { nombre: "Micaela" })}
        </pre>
      </section>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
        >
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          Guardar
        </button>
        {msg && (
          <p role="status" className={msg.ok ? "text-sm text-emerald-700" : "text-sm text-red-600"}>
            {msg.text}
          </p>
        )}
      </div>
    </form>
  );
}
