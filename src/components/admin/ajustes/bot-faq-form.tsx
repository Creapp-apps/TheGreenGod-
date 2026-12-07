"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { saveBotFaq } from "@/app/admin/ajustes/bot/actions";
import { BOT_FAQ_LIMITS, type BotFaqConfig } from "@/lib/bot/faq-config";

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
        <Field label="Gestión del trámite" hint="Ej. $30.000" error={errors.gestion} required>
          <input className={input} value={v.gestion} onChange={set("gestion")} maxLength={BOT_FAQ_LIMITS.valor} />
        </Field>
        <Field label="Cuota de socio" hint="Ej. $20.000 por mes" error={errors.cuota} required>
          <input className={input} value={v.cuota} onChange={set("cuota")} maxLength={BOT_FAQ_LIMITS.valor} />
        </Field>
      </section>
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
