"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { SuccessFlash } from "@/components/admin/ui/success-flash";
import { guardarPlanes } from "@/app/admin/ajustes/planes/actions";
import type { Plan } from "@/lib/paciente/plans";

const input = "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900";

const toNum = (s: string): number | null => {
  const n = Number(s.replace(/\./g, "").replace(",", "."));
  return s.trim() === "" || !Number.isFinite(n) ? null : n;
};

type Draft = { slug: string; nombre: string; gramos: string; cuota: string; beneficios: string };

export function PlanesForm({ defaultValues }: { defaultValues: Plan[] }) {
  const [rows, setRows] = useState<Draft[]>(() => defaultValues.map((p) => ({ slug: p.slug, nombre: p.nombre, gramos: String(p.gramos), cuota: p.cuota?.toString() ?? "", beneficios: p.beneficios.join("\n") })));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (slug: string, patch: Partial<Draft>) => setRows((rs) => rs.map((r) => (r.slug === slug ? { ...r, ...patch } : r)));

  // Referencia interna: cuánto baja la cuota por gramo respecto del primer plan con cuota (no se muestra al paciente).
  const perG = rows.map((r) => {
    const c = toNum(r.cuota);
    const g = toNum(r.gramos);
    return c && g ? c / g : null;
  });
  const ref = perG.find((x) => x != null) ?? null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    start(async () => {
      const planes = defaultValues.map((d) => {
        const r = rows.find((x) => x.slug === d.slug)!;
        return { ...d, nombre: r.nombre.trim(), gramos: toNum(r.gramos) ?? 0, cuota: toNum(r.cuota), beneficios: r.beneficios.split("\n").map((b) => b.trim()).filter(Boolean) };
      });
      const res = await guardarPlanes(planes);
      setErrors(res.fieldErrors ?? {});
      setMsg(res.ok ? { ok: true, text: "Guardado. Los planes con cuota ya se ofrecen en el portal del paciente." } : { ok: false, text: res.error === "error_guardar" ? "No pudimos guardar. Probá de nuevo." : "Revisá los campos marcados." });
    });
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      {rows.map((r, i) => {
        const ahorro = ref && perG[i] ? Math.round((1 - perG[i]! / ref) * 100) : null;
        return (
          <fieldset key={r.slug} className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4">
            <legend className="px-2 text-sm font-semibold">Plan {i + 1}</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-sm"><span className="text-xs font-medium text-neutral-600">Nombre</span><input className={input} value={r.nombre} onChange={(e) => set(r.slug, { nombre: e.target.value })} />{errors[`${r.slug}.nombre`] && <span className="block text-xs text-red-600">{errors[`${r.slug}.nombre`]}</span>}</label>
              <label className="space-y-1 text-sm"><span className="text-xs font-medium text-neutral-600">Gramos por mes</span><input className={input} inputMode="decimal" value={r.gramos} onChange={(e) => set(r.slug, { gramos: e.target.value })} />{errors[`${r.slug}.gramos`] && <span className="block text-xs text-red-600">{errors[`${r.slug}.gramos`]}</span>}</label>
              <label className="space-y-1 text-sm"><span className="text-xs font-medium text-neutral-600">Cuota mensual ($)</span><input className={input} inputMode="decimal" value={r.cuota} onChange={(e) => set(r.slug, { cuota: e.target.value })} placeholder="Vacío = no se ofrece" />{errors[`${r.slug}.cuota`] && <span className="block text-xs text-red-600">{errors[`${r.slug}.cuota`]}</span>}</label>
            </div>
            <label className="block space-y-1 text-sm"><span className="text-xs font-medium text-neutral-600">Beneficios (uno por línea)</span><textarea className={input} rows={4} value={r.beneficios} onChange={(e) => set(r.slug, { beneficios: e.target.value })} /></label>
            {ahorro !== null && i > 0 && <p className="text-xs text-neutral-500">Referencia interna: la cuota por gramo es {ahorro}% menor que la del primer plan. No se muestra al paciente.</p>}
          </fieldset>
        );
      })}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="inline-flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">{pending && <Loader2 className="size-4 animate-spin" aria-hidden />}Guardar planes</button>
        <SuccessFlash msg={msg} />
        {msg && !msg.ok && <p role="status" className={`text-sm text-red-700`}>{msg.text}</p>}
      </div>
    </form>
  );
}
