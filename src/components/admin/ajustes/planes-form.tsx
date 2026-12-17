"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from "lucide-react";
import { SuccessFlash } from "@/components/admin/ui/success-flash";
import { guardarPlanes, type GeneticaOpcion } from "@/app/admin/ajustes/planes/actions";
import { PlanCardView } from "@/components/paciente/plan-card-view";
import { MAX_PLANS, nuevoPlan, TONES, type Plan, type PlanTone } from "@/lib/paciente/plans";
import { ARTES, ARTE_INFO, type Arte } from "@/lib/paciente/artes";

const input = "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-2 focus:ring-neutral-900/10";
const label = "text-xs font-medium text-neutral-600";
const TONE_LABEL: Record<PlanTone, string> = { bronce: "Bronce", plata: "Plata", oro: "Oro", grafito: "Grafito" };

const toNum = (s: string): number | null => {
  const n = Number(s.replace(/\./g, "").replace(",", "."));
  return s.trim() === "" || !Number.isFinite(n) ? null : n;
};

type Draft = { slug: string; nombre: string; gramos: string; cuota: string; tono: PlanTone; beneficios: string; geneticas: string[]; arte: Arte | null };

const toDraft = (p: Plan): Draft => ({ slug: p.slug, nombre: p.nombre, gramos: String(p.gramos), cuota: p.cuota?.toString() ?? "", tono: p.tono, beneficios: p.beneficios.join("\n"), geneticas: p.geneticas, arte: p.arte });

/** Selector de genéticas del plan: buscador, marcar/quitar todas y contador. */
function GeneticasPicker({ options, value, onChange, error }: { options: GeneticaOpcion[]; value: string[]; onChange: (ids: string[]) => void; error?: string }) {
  const [q, setQ] = useState("");
  const chosen = new Set(value);
  const shown = options.filter((o) => o.nombre.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (id: string) => onChange(chosen.has(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={label}>Genéticas que incluye ({options.filter((o) => chosen.has(o.id)).length} de {options.length})</span>
        <span className="flex gap-1 text-xs">
          <button type="button" className="rounded px-2 py-1 hover:bg-neutral-100" onClick={() => onChange([...new Set([...value, ...shown.map((o) => o.id)])])}>Marcar {q.trim() ? "las filtradas" : "todas"}</button>
          <button type="button" className="rounded px-2 py-1 hover:bg-neutral-100" onClick={() => onChange(q.trim() ? value.filter((id) => !shown.some((o) => o.id === id)) : [])}>Quitar {q.trim() ? "las filtradas" : "todas"}</button>
        </span>
      </div>
      <input className={input} placeholder="Buscar genética…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar genética" />
      <ul className="max-h-48 divide-y divide-neutral-100 overflow-y-auto rounded-md border border-neutral-200">
        {shown.length === 0 && <li className="px-3 py-2 text-sm text-neutral-500">{options.length === 0 ? "Todavía no hay genéticas en el catálogo." : "Ninguna coincide."}</li>}
        {shown.map((o) => (
          <li key={o.id}>
            <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-neutral-50">
              <input type="checkbox" checked={chosen.has(o.id)} onChange={() => toggle(o.id)} />
              <span>{o.nombre}</span>
              {!o.publicada && <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] text-neutral-500">sin publicar</span>}
            </label>
          </li>
        ))}
      </ul>
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  );
}

export function PlanesForm({ defaultValues, geneticas }: { defaultValues: Plan[]; geneticas: GeneticaOpcion[] }) {
  const [rows, setRows] = useState<Draft[]>(() => defaultValues.map(toDraft));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (slug: string, patch: Partial<Draft>) => setRows((rs) => rs.map((r) => (r.slug === slug ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) =>
    setRows((rs) => {
      const j = i + d;
      if (j < 0 || j >= rs.length) return rs;
      const next = [...rs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const add = () =>
    setRows((rs) => {
      const p = nuevoPlan(rs.map((r) => ({ ...toPlan(r) })));
      return [...rs, toDraft(p)];
    });
  const remove = (slug: string) => {
    setRows((rs) => rs.filter((r) => r.slug !== slug));
    setConfirmDel(null);
  };

  const anyCuota = rows.some((r) => (toNum(r.cuota) ?? 0) > 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    start(async () => {
      const res = await guardarPlanes(rows.map(toPlan));
      setErrors(res.fieldErrors ?? {});
      setMsg(
        res.ok
          ? { ok: true, text: "Guardado. Los planes con cuota ya se ofrecen en el portal del paciente." }
          : { ok: false, text: res.error === "error_guardar" ? "No se pudo guardar. Probá de nuevo." : (res.fieldErrors?.planes ?? "Revisá los campos marcados.") },
      );
    });
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      {rows.length === 0 && <p className="rounded-xl border border-dashed border-neutral-300 p-4 text-sm text-neutral-600">No hay planes. Creá uno con «+ Crear plan».</p>}
      {rows.length > 0 && !anyCuota && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Ningún plan tiene cuota: nadie va a poder pedir.</p>}
      {rows.map((r, i) => {
        const cuota = toNum(r.cuota);
        const preview = { arte: r.arte, mesesSeguidos: 2, nombre: r.nombre.trim() || "Sin nombre", tono: r.tono, gramos: toNum(r.gramos) ?? 0, cuota, cuotaFinal: cuota && cuota > 0 ? cuota : null, descuentoPct: 0, beneficios: r.beneficios.split("\n").map((b) => b.trim()).filter(Boolean) };
        return (
          <fieldset key={r.slug} className="rounded-2xl border border-neutral-200 bg-white p-4">
            <legend className="px-2 text-sm font-semibold">Plan {i + 1}</legend>
            <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-sm"><span className={label}>Nombre</span><input className={input} value={r.nombre} onChange={(e) => set(r.slug, { nombre: e.target.value })} />{errors[`${r.slug}.nombre`] && <span className="text-xs text-red-700">{errors[`${r.slug}.nombre`]}</span>}</label>
                  <label className="space-y-1 text-sm"><span className={label}>Color de la tarjeta</span><select className={input} value={r.tono} onChange={(e) => set(r.slug, { tono: e.target.value as PlanTone })}>{TONES.map((t) => <option key={t} value={t}>{TONE_LABEL[t]}</option>)}</select></label>
                  <label className="space-y-1 text-sm"><span className={label}>Dispensa mensual (gramos)</span><input className={input} inputMode="decimal" value={r.gramos} onChange={(e) => set(r.slug, { gramos: e.target.value })} />{errors[`${r.slug}.gramos`] && <span className="text-xs text-red-700">{errors[`${r.slug}.gramos`]}</span>}</label>
                  <label className="space-y-1 text-sm"><span className={label}>Precio mensual ($, vacío = no se ofrece)</span><input className={input} inputMode="decimal" value={r.cuota} onChange={(e) => set(r.slug, { cuota: e.target.value })} />{errors[`${r.slug}.cuota`] && <span className="text-xs text-red-700">{errors[`${r.slug}.cuota`]}</span>}</label>
                </div>
                <div className="space-y-2">
                  <span className={label}>Ilustración de la tarjeta</span>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Ilustración de la tarjeta">
                    {ARTES.map((a) => (
                      <button key={a} type="button" role="radio" aria-checked={r.arte === a} onClick={() => set(r.slug, { arte: a })} title={ARTE_INFO[a].descripcion}
                        className={`w-16 overflow-hidden rounded-lg border-2 text-center text-[11px] ${r.arte === a ? "border-neutral-900" : "border-transparent hover:border-neutral-300"}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- miniatura fija de la galería */}
                        <img src={ARTE_INFO[a].src} alt="" className="aspect-[2/3] w-full object-cover" />
                        <span className="block px-1 py-0.5">{ARTE_INFO[a].nombre}</span>
                      </button>
                    ))}
                    <button type="button" role="radio" aria-checked={r.arte === null} onClick={() => set(r.slug, { arte: null })} className={`grid w-16 place-items-center rounded-lg border-2 px-1 text-center text-[11px] ${r.arte === null ? "border-neutral-900" : "border-neutral-200 hover:border-neutral-300"}`}>Clásica (solo color)</button>
                  </div>
                  {errors[`${r.slug}.arte`] && <span className="text-xs text-red-700">{errors[`${r.slug}.arte`]}</span>}
                </div>
                <GeneticasPicker options={geneticas} value={r.geneticas} onChange={(ids) => set(r.slug, { geneticas: ids })} error={errors[`${r.slug}.geneticas`]} />
                <label className="block space-y-1 text-sm"><span className={label}>Beneficios (uno por línea)</span><textarea className={input} rows={3} value={r.beneficios} onChange={(e) => set(r.slug, { beneficios: e.target.value })} />{errors[`${r.slug}.beneficios`] && <span className="text-xs text-red-700">{errors[`${r.slug}.beneficios`]}</span>}</label>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Subir el plan ${r.nombre}`} className="rounded-md border border-neutral-300 p-1.5 hover:bg-neutral-100 disabled:opacity-40"><ArrowUp className="size-4" aria-hidden="true" /></button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`Bajar el plan ${r.nombre}`} className="rounded-md border border-neutral-300 p-1.5 hover:bg-neutral-100 disabled:opacity-40"><ArrowDown className="size-4" aria-hidden="true" /></button>
                  {confirmDel === r.slug ? (
                    <span role="group" aria-label="Confirmar borrado" className="flex flex-wrap items-center gap-2 rounded-md border border-red-200 bg-red-50 py-1 pr-1 pl-2 text-xs text-red-900">
                      ¿Borrar el plan «{r.nombre.trim() || "sin nombre"}»? Los pedidos anteriores no se tocan.
                      <button type="button" onClick={() => remove(r.slug)} className="rounded bg-red-700 px-2 py-1 font-medium text-white hover:bg-red-800">Sí, borrar</button>
                      <button type="button" onClick={() => setConfirmDel(null)} className="rounded px-2 py-1 hover:bg-red-100" autoFocus>Cancelar</button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setConfirmDel(r.slug)} className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm text-red-700 hover:bg-red-50"><Trash2 className="size-4" aria-hidden="true" />Borrar plan</button>
                  )}
                </div>
              </div>
              <div>
                <p className={`${label} mb-2`}>Así lo ve el paciente</p>
                <div className="pub-root rounded-2xl bg-pub-night p-3 text-pub-on-night [color-scheme:dark]">
                  <PlanCardView plan={preview} memberName="Nombre Apellido" memberNumber="0000" />
                </div>
              </div>
            </div>
          </fieldset>
        );
      })}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={add} disabled={rows.length >= MAX_PLANS} className="inline-flex items-center gap-2 rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"><Plus className="size-4" aria-hidden="true" />Crear plan</button>
        <button type="submit" disabled={pending} className="inline-flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">{pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}Guardar planes</button>
        <SuccessFlash msg={msg} />
        {msg && !msg.ok && <p role="status" className="text-sm text-red-700">{msg.text}</p>}
      </div>
      {rows.length >= MAX_PLANS && <p className="text-xs text-neutral-500">Llegaste al máximo de {MAX_PLANS} planes.</p>}
    </form>
  );
}

/** Borrador del editor → plan para guardar (el servidor valida de nuevo todo). */
function toPlan(r: Draft): Plan {
  return { slug: r.slug, nombre: r.nombre.trim(), gramos: toNum(r.gramos) ?? 0, cuota: toNum(r.cuota), tono: r.tono, beneficios: r.beneficios.split("\n").map((b) => b.trim()).filter(Boolean), geneticas: r.geneticas, arte: r.arte };
}
