"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { Select } from "@/components/admin/ui/select";
import { labelCls } from "@/components/admin/finanzas/dialog";

const MODOS = [{ value: "", label: "Todas" }, { value: "envio", label: "Envío" }, { value: "retiro", label: "Retiro en sede" }];

/** Filtro de período del módulo contable: calendarios del panel, navegación suave (muestra el skeleton) y descarga opcional. */
export function RangeFilter({ basePath, from, to, modo, withModo = false, exportHref }: {
  basePath: string;
  from: string;
  to: string;
  modo?: string;
  withModo?: boolean;
  exportHref?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);
  const [m, setM] = useState(modo ?? "");

  function apply(e: React.FormEvent) {
    e.preventDefault();
    const q = new URLSearchParams();
    if (f) q.set("from", f);
    if (t) q.set("to", t);
    if (withModo && m) q.set("modo", m);
    start(() => router.push(`${basePath}?${q.toString()}`));
  }

  return (
    <form onSubmit={apply} className="flex flex-wrap items-end gap-2">
      <div className="w-40"><label className={labelCls}>Desde</label><DatePicker value={f} onChange={setF} clearable={false} aria-label="Desde" /></div>
      <div className="w-40"><label className={labelCls}>Hasta</label><DatePicker value={t} onChange={setT} clearable={false} aria-label="Hasta" /></div>
      {withModo && <div className="w-40"><label className={labelCls}>Entrega</label><Select value={m} onChange={setM} options={MODOS} aria-label="Entrega" /></div>}
      <button type="submit" disabled={pending} className="inline-flex h-10 items-center gap-2 rounded-md border border-neutral-300 px-4 text-sm transition-[background-color,transform] hover:bg-neutral-100 active:scale-[0.97] disabled:opacity-60">
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}Ver
      </button>
      {exportHref && (
        <a href={exportHref} className="inline-flex h-10 items-center gap-2 rounded-md bg-neutral-900 px-4 text-sm font-medium text-white transition-[background-color,transform] hover:bg-neutral-800 active:scale-[0.97]">
          <Download className="size-4" aria-hidden />Descargar CSV
        </a>
      )}
    </form>
  );
}
