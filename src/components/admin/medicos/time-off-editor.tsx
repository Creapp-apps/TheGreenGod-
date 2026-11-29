"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import type { TimeOffInput, TimeOffRow } from "@/app/admin/medicos/actions";

type Result = { ok: boolean; error?: string };
type Props = {
  items: TimeOffRow[];
  onAdd: (t: TimeOffInput) => Promise<Result>;
  onRemove: (id: string) => Promise<Result>;
};

const input =
  "rounded-md border border-neutral-300 px-2 py-1.5 text-sm outline-none focus:border-neutral-900";

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);

const fmtDate = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};

export function TimeOffEditor({ items, onAdd, onRemove }: Props) {
  const [date, setDate] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();

  const add = () => {
    setError(null);
    if (!date) return setError("Elegí una fecha.");
    if ((start && !end) || (!start && end))
      return setError("Completá ambos horarios o dejá los dos vacíos.");
    if (start && end && start >= end)
      return setError("El horario de inicio debe ser anterior al de fin.");
    run(async () => {
      const res = await onAdd({
        date,
        start_time: start || null,
        end_time: end || null,
        reason: reason.trim() || null,
      });
      if (res.ok) {
        setDate("");
        setStart("");
        setEnd("");
        setReason("");
      } else setError("No pudimos guardar la licencia. Probá de nuevo.");
    });
  };

  const remove = (id: string) => {
    setError(null);
    run(async () => {
      const res = await onRemove(id);
      if (!res.ok) setError("No pudimos quitar la licencia. Probá de nuevo.");
    });
  };

  return (
    <section className="space-y-3 rounded-md border border-neutral-200 p-4">
      <h2 className="text-sm font-semibold">Licencias y bloqueos</h2>
      {items.length === 0 ? (
        <p className="text-sm text-neutral-500">No hay bloqueos próximos.</p>
      ) : (
        <ul className="divide-y divide-neutral-100 text-sm">
          {items.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 py-2">
              <span>
                <span className="font-medium">{fmtDate(t.date)}</span>{" "}
                {t.start_time && t.end_time
                  ? `${hhmm(t.start_time)} a ${hhmm(t.end_time)}`
                  : "Todo el día"}
                {t.reason && <span className="text-neutral-500"> · {t.reason}</span>}
              </span>
              <button
                type="button"
                aria-label="Quitar bloqueo"
                disabled={pending}
                onClick={() => remove(t.id)}
                className="rounded-md p-2 text-neutral-500 hover:bg-neutral-100 disabled:opacity-50"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1">
          <span className="block text-xs text-neutral-500">Fecha</span>
          <input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-neutral-500">Desde (opcional)</span>
          <input type="time" className={input} value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-neutral-500">Hasta (opcional)</span>
          <input type="time" className={input} value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <label className="min-w-40 flex-1 space-y-1">
          <span className="block text-xs text-neutral-500">Motivo</span>
          <input className={`${input} w-full`} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <button
          type="button"
          onClick={add}
          disabled={pending}
          className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
        >
          Agregar bloqueo
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
