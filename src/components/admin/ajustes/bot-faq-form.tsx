"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { saveBotFaq } from "@/app/admin/ajustes/bot/actions";
import { BOT_FAQ_LIMITS, type BotFaqConfig } from "@/lib/bot/faq-config";

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";

function Field({ label, hint, error, required, group, children }: { label: string; hint?: string; error?: string; required?: boolean; group?: boolean; children: React.ReactNode }) {
  // `group`: el campo tiene botones propios; un <label> los activaría al tocar el texto.
  const Wrap = group ? "div" : "label";
  return (
    <Wrap className="block space-y-1">
      <span className="flex items-center gap-2 text-xs font-medium text-neutral-600">
        {label}
        {required && <span className="rounded-full bg-red-50 px-1.5 text-[10px] font-semibold uppercase leading-4 tracking-wide text-red-700">Obligatorio</span>}
      </span>
      {children}
      {hint && !error && <span className="block text-xs text-neutral-500">{hint}</span>}
      {error && <span className="block text-xs text-red-600">{error}</span>}
    </Wrap>
  );
}

export function BotFaqForm({ defaultValues }: { defaultValues: BotFaqConfig }) {
  const [v, setV] = useState<BotFaqConfig>(defaultValues);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof BotFaqConfig) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setV((cur) => ({ ...cur, [k]: e.target.value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    start(async () => {
      const res = await saveBotFaq(v);
      setErrors(res.fieldErrors ?? {});
      setMsg(res.ok ? { ok: true, text: "Guardado. El bot ya usa estos datos." } : { ok: false, text: res.error === "error_guardar" ? "No pudimos guardar. Probá de nuevo." : "Revisá los campos marcados." });
    });
  };

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <section className="grid gap-4 sm:grid-cols-3">
        <Field label="Consulta médica" hint="Ej. $60.000" error={errors.consulta} required>
          <input className={input} value={v.consulta} onChange={set("consulta")} maxLength={BOT_FAQ_LIMITS.valor} />
        </Field>
        <Field
          label="Gestión del trámite"
          hint={v.gestion_cobra ? "Ej. $30.000" : "El bot aclara que la gestión no tiene costo y que solo se paga la consulta médica."}
          error={errors.gestion}
          required={v.gestion_cobra}
          group
        >
          <div className="space-y-2">
            <div role="radiogroup" aria-label="¿Cobran la gestión del trámite?" className="inline-flex rounded-xl bg-neutral-100 p-1">
              {([true, false] as const).map((cobra) => (
                <button
                  key={String(cobra)}
                  type="button"
                  role="radio"
                  aria-checked={v.gestion_cobra === cobra}
                  onClick={() => setV((cur) => ({ ...cur, gestion_cobra: cobra, gestion: cobra ? cur.gestion : "" }))}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold tracking-wide transition-colors ${v.gestion_cobra === cobra ? "bg-neutral-900 text-white" : "text-neutral-600 hover:text-neutral-900"}`}
                >
                  {cobra ? "SI COBRAMOS" : "NO COBRAMOS"}
                </button>
              ))}
            </div>
            <input
              className={`${input} disabled:cursor-not-allowed disabled:bg-neutral-100 disabled:text-neutral-400`}
              value={v.gestion}
              onChange={set("gestion")}
              maxLength={BOT_FAQ_LIMITS.valor}
              disabled={!v.gestion_cobra}
              placeholder={v.gestion_cobra ? "" : "Sin costo"}
            />
          </div>
        </Field>
        <Field label="Cuota de socio" hint="Ej. $20.000 por mes" error={errors.cuota} required>
          <input className={input} value={v.cuota} onChange={set("cuota")} maxLength={BOT_FAQ_LIMITS.valor} />
        </Field>
      </section>
      <Field
        label="Plazo del trámite (opcional)"
        hint="Se le cuenta a quien aún no tiene REPROCANN. Ej. generalmente demora entre 24 y 48 hs"
        error={errors.plazo}
      >
        <input className={input} value={v.plazo ?? ""} onChange={set("plazo")} maxLength={BOT_FAQ_LIMITS.valor} />
      </Field>
      <Field
        label="Cuota y dispensa (opcional)"
        hint="Cómo le explicás a quien pregunta cuánto cuesta asociarse y cómo funciona la dispensa. Escribí {{cuota}} donde va la cuota mensual cargada arriba. Una línea en blanco separa los mensajes."
        error={errors.dispensa}
      >
        <textarea className={input} rows={5} value={v.dispensa ?? ""} onChange={set("dispensa")} maxLength={BOT_FAQ_LIMITS.texto} />
      </Field>
      <Field
        label="Otros valores y modalidades"
        hint="Texto libre: promociones, formas de pago, autocultivo, etc. Una línea en blanco separa los mensajes."
        error={errors.valores}
      >
        <textarea className={input} rows={4} value={v.valores} onChange={set("valores")} maxLength={BOT_FAQ_LIMITS.texto} />
      </Field>
      <Field
        label="¿Son de fiar? (quiénes somos)"
        hint="Cómo respondés a quien duda: personería, registros, cómo verificar."
        error={errors.confianza}
        required
      >
        <textarea className={input} rows={4} value={v.confianza} onChange={set("confianza")} maxLength={BOT_FAQ_LIMITS.texto} />
      </Field>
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
