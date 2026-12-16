"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { SuccessFlash } from "@/components/admin/ui/success-flash";
import { guardarPermanencia } from "@/app/admin/ajustes/planes/actions";
import type { PermanenciaStep } from "@/lib/paciente/plans";

const MESES = [3, 6, 12] as const;
const input = "w-24 rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none hover:border-neutral-400 focus:border-neutral-900";

/** Descuento por permanencia: cuánto baja la cuota después de 3, 6 y 12 meses seguidos con plan pagado. Vacío = sin descuento. */
export function PermanenciaForm({ defaultValues }: { defaultValues: PermanenciaStep[] }) {
  const [pct, setPct] = useState<Record<number, string>>(() => Object.fromEntries(MESES.map((m) => [m, defaultValues.find((s) => s.desde === m)?.pct.toString() ?? ""])));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    start(async () => {
      const steps = MESES.flatMap((m) => {
        const n = Number(pct[m].replace(",", "."));
        return pct[m].trim() !== "" && Number.isFinite(n) && n > 0 ? [{ desde: m, pct: n }] : [];
      });
      const res = await guardarPermanencia(steps);
      setMsg(res.ok ? { ok: true, text: "Guardado." } : { ok: false, text: "Revisá los porcentajes (entre 0 y 50)." });
    });
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4">
      <div>
        <h3 className="text-sm font-semibold">Descuento por permanencia</h3>
        <p className="text-xs text-neutral-500">Baja la cuota del mes cuando la persona viene sosteniendo su plan mes a mes. Se aplica solo en la cuota del plan, nunca sobre un precio por gramo.</p>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        {MESES.map((m) => (
          <label key={m} className="space-y-1 text-sm">
            <span className="text-xs font-medium text-neutral-600">{m} meses seguidos (%)</span>
            <input className={input} inputMode="decimal" value={pct[m]} onChange={(e) => setPct((p) => ({ ...p, [m]: e.target.value }))} placeholder="Sin descuento" />
          </label>
        ))}
        <button type="submit" disabled={pending} className="inline-flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">{pending && <Loader2 className="size-4 animate-spin" aria-hidden />}Guardar</button>
      </div>
      <SuccessFlash msg={msg} />
      {msg && !msg.ok && <p role="status" className="text-sm text-red-700">{msg.text}</p>}
    </form>
  );
}
