"use client";

import { SuccessModal } from "@/components/admin/ui/success-modal";
import { useState, useTransition } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Plus, Trash2 } from "lucide-react";
import { spawn } from "@/components/admin/ui/spawn";
import type { AvailabilityBlock } from "@/app/admin/medicos/actions";
import { Select } from "@/components/admin/ui/select";
import { TimeSelect } from "@/components/admin/ui/time-select";

type Props = {
  initial: AvailabilityBlock[];
  onSave: (blocks: AvailabilityBlock[]) => Promise<{ ok: boolean; error?: string }>;
};

const DAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

const input =
  "rounded-md border border-neutral-300 px-2 py-1.5 text-sm outline-none focus:border-neutral-900";

/** Postgres devuelve HH:MM:SS; el input time y la validación usan HH:MM. */
const hhmm = (t: string) => t.slice(0, 5);

type Row = { id: string; weekday: number; start_time: string; end_time: string; slot_minutes: string };
const rid = () => Math.random().toString(36).slice(2);

export function AvailabilityEditor({ initial, onSave }: Props) {
  const [rows, setRows] = useState<Row[]>(
    initial.map((b) => ({
      id: rid(),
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
      { id: rid(), weekday: 1, start_time: "09:00", end_time: "13:00", slot_minutes: "30" },
    ]);
  };

  // Relleno rápido: "Lunes, Miércoles y Viernes de 12 a 16" se carga de una vez para todos los días tildados.
  const [quickDays, setQuickDays] = useState<number[]>([]);
  const [quick, setQuick] = useState({ start_time: "09:00", end_time: "13:00", slot_minutes: "30" });
  const ORDER = [1, 2, 3, 4, 5, 6, 0]; // lunes primero
  const applyQuick = () => {
    if (quickDays.length === 0) return setError("Elegí al menos un día.");
    if (!quick.start_time || !quick.end_time || quick.start_time >= quick.end_time) return setError("El inicio debe ser anterior al fin.");
    setError(null);
    setSaved(false);
    setRows((r) => {
      // No repite un bloque idéntico (mismo día y horario) y deja los nuevos ordenados de lunes a domingo.
      const fresh = ORDER.filter((d) => quickDays.includes(d))
        .map((weekday) => ({ id: rid(), weekday, ...quick }))
        .filter((n) => !r.some((x) => x.weekday === n.weekday && x.start_time === n.start_time && x.end_time === n.end_time));
      return [...r, ...fresh];
    });
    setQuickDays([]);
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
    <MotionConfig reducedMotion="user">
    <section className="space-y-3 rounded-md border border-neutral-200 p-4">
      <h2 className="text-sm font-semibold">Disponibilidad semanal</h2>
      <div className="space-y-2 rounded-lg bg-neutral-50 p-3">
        <p className="text-xs font-medium text-neutral-600">Carga rápida: elegí los días y un horario</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Días de atención">
          {ORDER.map((d) => {
            const on = quickDays.includes(d);
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                onClick={() => setQuickDays((q) => (on ? q.filter((x) => x !== d) : [...q, d]))}
                className={`rounded-full border px-3 py-1 text-sm transition-colors ${on ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300 bg-white hover:bg-neutral-100"}`}
              >
                {DAYS[d].slice(0, 3)}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1">
            <span className="block text-xs text-neutral-500">Desde</span>
            <TimeSelect className="w-28" aria-label="Desde (carga rápida)" value={quick.start_time} onChange={(v) => setQuick((q) => ({ ...q, start_time: v }))} />
          </label>
          <label className="space-y-1">
            <span className="block text-xs text-neutral-500">Hasta</span>
            <TimeSelect className="w-28" aria-label="Hasta (carga rápida)" value={quick.end_time} onChange={(v) => setQuick((q) => ({ ...q, end_time: v }))} />
          </label>
          <label className="space-y-1">
            <span className="block text-xs text-neutral-500">Turno (min)</span>
            <input type="number" min={1} step={1} className={`${input} w-24`} value={quick.slot_minutes} onChange={(e) => setQuick((q) => ({ ...q, slot_minutes: e.target.value }))} />
          </label>
          <button type="button" onClick={applyQuick} className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-100">
            Agregar a los días elegidos
          </button>
        </div>
      </div>
      <AnimatePresence initial={false}>
        {rows.length === 0 && (
          <motion.p key="vacio" {...spawn} className="overflow-hidden text-sm text-neutral-500">
            Todavía no hay bloques cargados.
          </motion.p>
        )}
      </AnimatePresence>
      <ul>
        <AnimatePresence initial={false}>
        {rows.map((r, i) => (
          <motion.li key={r.id} {...spawn} className="overflow-hidden"><div className="flex flex-wrap items-end gap-2 py-1">
            <label className="space-y-1">
              <span className="block text-xs text-neutral-500">Día</span>
              <Select
                className="w-36"
                aria-label="Día"
                value={String(r.weekday)}
                onChange={(v) => update(i, { weekday: Number(v) })}
                options={DAYS.map((d, n) => ({ value: String(n), label: d }))}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-neutral-500">Desde</span>
              <TimeSelect
                className="w-28"
                aria-label="Desde"
                value={r.start_time}
                onChange={(v) => update(i, { start_time: v })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-neutral-500">Hasta</span>
              <TimeSelect
                className="w-28"
                aria-label="Hasta"
                value={r.end_time}
                onChange={(v) => update(i, { end_time: v })}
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
          </div></motion.li>
        ))}
        </AnimatePresence>
      </ul>

      <AnimatePresence initial={false}>
        {error && (
          <motion.p key="err" {...spawn} role="alert" className="overflow-hidden text-sm text-red-600">
            {error}
          </motion.p>
        )}
      </AnimatePresence>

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
      <SuccessModal open={saved} onClose={() => setSaved(false)} message="¡Disponibilidad guardada!" />
    </section>
    </MotionConfig>
  );
}
