"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createMovementFromLine, importStatement, reconcile, type PendingLine, type PendingMovement } from "@/app/admin/contable/conciliacion-actions";
import type { Suggestion } from "@/lib/finanzas/reconcile";
import { formatMoney } from "@/lib/finanzas/rules";

const fmt = (iso: string) => iso.split("-").reverse().join("/");
type Cat = { id: string; name: string; kind: "ingreso" | "egreso" };

export function ReconcileBoard({ accounts, currentId, categories, lines, movements, suggestions }: {
  accounts: { id: string; name: string; kind: string }[];
  currentId: string;
  categories: Cat[];
  lines: PendingLine[];
  movements: PendingMovement[];
  suggestions: Suggestion[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cat, setCat] = useState<Record<string, string>>({});
  const movById = new Map(movements.map((m) => [m.id, m]));
  const sugOf = new Map(suggestions.map((s) => [s.lineId, s]));
  const kindOf = accounts.find((a) => a.id === currentId)?.kind === "mercadopago" ? "mercadopago" : "bbva";

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, okText?: string) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      setMsg(r.ok ? (okText ? { ok: true, text: okText } : null) : { ok: false, text: r.error ?? "No se pudo." });
      if (r.ok) router.refresh();
    });

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    run(async () => {
      const r = await importStatement(currentId, kindOf, file.name, text);
      if (r.ok) setMsg({ ok: true, text: `Importamos ${r.nuevas} movimientos nuevos (${r.repetidas} ya estaban${r.errores ? `, ${r.errores} filas ilegibles` : ""}).` });
      return { ok: r.ok, error: r.error };
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium text-neutral-600">Caja
          <select value={currentId} onChange={(e) => router.push(`/admin/contable/conciliacion?cuenta=${e.target.value}`)} className="mt-1 block h-10 rounded-md border border-neutral-300 px-2 text-sm font-normal">
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="inline-flex h-10 cursor-pointer items-center rounded-md bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-800">
          Subir extracto (.csv)
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={onFile} disabled={pending} />
        </label>
        <p className="text-sm text-neutral-500">{lines.length} líneas sin movimiento · {movements.length} movimientos sin conciliar</p>
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded-md border px-3 py-2 text-sm ${msg.ok ? "border-green-200 bg-green-50 text-green-800" : "border-red-200 bg-red-50 text-red-700"}`}>{msg.text}</p>}

      <section className="space-y-2">
        <h2 className="font-medium">Líneas del extracto sin conciliar</h2>
        {lines.length === 0 ? <p className="text-sm text-neutral-500">No hay líneas pendientes.</p> : (
          <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
            {lines.map((l) => {
              const s = sugOf.get(l.id);
              const m = s ? movById.get(s.movementId) : undefined;
              const opts = categories.filter((c) => c.kind === (l.amount > 0 ? "ingreso" : "egreso"));
              return (
                <li key={l.id} className="space-y-2 p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-neutral-500">{fmt(l.occurredOn)}</span>
                    <span className="min-w-0 flex-1">{l.description || "—"}</span>
                    <span className={`font-semibold ${l.amount < 0 ? "text-red-700" : "text-green-700"}`}>{formatMoney(l.amount)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {s && m && (
                      <button type="button" disabled={pending} onClick={() => run(() => reconcile(l.id, m.id))} className="rounded-md bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-50">
                        Conciliar con «{m.description ?? "movimiento"}» ({fmt(m.occurredOn)})
                      </button>
                    )}
                    <select value={cat[l.id] ?? ""} onChange={(e) => setCat((c) => ({ ...c, [l.id]: e.target.value }))} className="h-8 rounded-md border border-neutral-300 px-2 text-xs" aria-label="Categoría">
                      <option value="">Crear movimiento con categoría…</option>
                      {opts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    {cat[l.id] && <button type="button" disabled={pending} onClick={() => run(() => createMovementFromLine(l.id, cat[l.id]))} className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs hover:bg-neutral-100 disabled:opacity-50">Crear y conciliar</button>}
                    {!s && l.amount !== 0 && <span className="text-xs text-neutral-400">Sin coincidencia automática</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Movimientos de la caja sin conciliar</h2>
        {movements.length === 0 ? <p className="text-sm text-neutral-500">Todo lo que hay en la caja está conciliado.</p> : (
          <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
            {movements.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                <span className="text-neutral-500">{fmt(m.occurredOn)}</span>
                <span className="min-w-0 flex-1">{m.description ?? "—"}</span>
                <span className={`font-semibold ${m.signedAmount < 0 ? "text-red-700" : "text-green-700"}`}>{formatMoney(m.signedAmount)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
