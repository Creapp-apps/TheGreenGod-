"use client";

import { useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { AvailabilityBlock } from "@/app/admin/medicos/actions";

type Props = {
  initial: AvailabilityBlock[];
  onSave: (blocks: AvailabilityBlock[]) => Promise<{ ok: boolean; error?: string }>;
};

const DAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

const input =
  "rounded-md border border-neutral-300 px-2 py-1.5 text-sm outline-none focus:border-neutral-900";

/** Postgres devuelve HH:MM:SS; el input time y la validación usan HH:MM. */
const hhmm = (t: string) => t.slice(0, 5);

type Row = { weekday: number; start_time: string; end_time: string; slot_minutes: string };

export function AvailabilityEditor({ initial, onSave }: Props) {
  const [rows, setRows] = useState<Row[]>(
    initial.map((b) => ({
      weekday: b.weekday,
      start_time: hhmm(b.start_time),
      end_time: hhmm(b.end_time),
      slot_minutes: String(b.slot_minutes),
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  const update = (i: number, patch: Partial<Row>) => {
    setSaved(false);
    setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  };

  const add = () => {
    setSaved(false);
    setRows((r) => [
      ...r,
      { weekday: 1, start_time: "09:00", end_time: "13:00", slot_minutes: "30" },
    ]);
  };

  const save = () => {
    setError(null);
    setSaved(false);
    const blocks: AvailabilityBlock[] = [];
    for (const r of rows) {
      const slot = Number(r.slot_minutes);
      if (!r.start_time || !r.end_time || r.start_time >= r.end_time) {
        setError("En cada bloque, el horario de inicio debe ser anterior al de fin.");
        return;
      }
      if (!Number.isInteger(slot) || slot <= 0) {
        setError("La duración del turno debe ser un número entero mayor a 0.");
        return;
      }
      blocks.push({
        weekday: r.weekday,
        start_time: r.start_time,
        end_time: r.end_time,
        slot_minutes: slot,
      });
    }
    start(async () => {
      const res = await onSave(blocks);
      if (res.ok) setSaved(true);
      else setError("No pudimos guardar la disponibilidad. Probá de nuevo.");
    });
  };

  return (
    <section className="space-y-3 rounded-md border border-neutral-200 p-4">
      <h2 className="text-sm font-semibold">Disponibilidad semanal</h2>
      {rows.length === 0 && (
        <p className="text-sm text-neutral-500">Todavía no hay bloques cargados.</p>
      )}
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={i} className="flex flex-wrap items-end gap-2">
            <label className="space-y-1">
              <span className="block text-xs text-neutral-500">Día</span>
              <select
                className={input}
                value={r.weekday}
                onChange={(e) => update(i, { weekday: Number(e.target.value) })}
              >
                {DAYS.map((d, n) => (
                  <option key={n} value={n}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-neutral-500">Desde</span>
              <input
                type="time"
                className={input}
                value={r.start_time}
                onChange={(e) => update(i, { start_time: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-neutral-500">Hasta</span>
              <input
                type="time"
                className={input}
                value={r.end_time}
                onChange={(e) => update(i, { end_time: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-neutral-500">Turno (min)</span>
              <input
                type="number"
                min={1}
                step={1}
                className={`${input} w-24`}
                value={r.slot_minutes}
                onChange={(e) => update(i, { slot_minutes: e.target.value })}
              />
            </label>
            <button
              type="button"
              aria-label="Quitar bloque"
              onClick={() => {
                setSaved(false);
                setRows((x) => x.filter((_, j) => j !== i));
              }}
              className="rounded-md p-2 text-neutral-500 hover:bg-neutral-100"
            >
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {saved && <p className="text-sm text-green-700">Disponibilidad guardada.</p>}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={add}
          className="flex items-center gap-1 rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
        >
          <Plus className="size-4" />
          Agregar bloque
        </button>
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
        >
          Guardar disponibilidad
        </button>
      </div>
    </section>
  );
}
