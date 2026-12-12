"use client";

import { SuccessModal } from "@/components/admin/ui/success-modal";
import { useState, useTransition } from "react";
import { spawn } from "@/components/admin/ui/spawn";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import type { AvailabilityBlock, DateRange } from "@/app/admin/medicos/actions";
import { TimeSelect } from "@/components/admin/ui/time-select";
import { cn } from "@/lib/utils";

type Props = {
  /** Rangos por fecha ya guardados (YYYY-MM-DD). */
  initial: { date: string; start_time: string; end_time: string; slot_minutes: number }[];
  /** Horario semanal: solo sirve de sugerencia al abrir un día sin horarios. */
  weekly: AvailabilityBlock[];
  onSaveDate: (date: string, ranges: DateRange[]) => Promise<{ ok: boolean; error?: string }>;
};

const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const WEEK = ["L", "M", "X", "J", "V", "S", "D"];
const hhmm = (t: string) => t.slice(0, 5);
const ymd = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const input = "w-20 rounded-md border border-neutral-300 px-2 py-1.5 text-sm outline-none focus:border-neutral-900";

type Row = { start_time: string; end_time: string; slot_minutes: string };

/** Agenda a medida: se elige cada día del mes y se le cargan sus propios rangos horarios. */
export function MonthAvailabilityEditor({ initial, weekly, onSaveDate }: Props) {
  const now = new Date();
  const today = ymd(now.getFullYear(), now.getMonth(), now.getDate());
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [byDate, setByDate] = useState<Record<string, Row[]>>(() => {
    const m: Record<string, Row[]> = {};
    for (const r of initial) (m[r.date] ??= []).push({ start_time: hhmm(r.start_time), end_time: hhmm(r.end_time), slot_minutes: String(r.slot_minutes) });
    return m;
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null); // confirmación del último guardado (modal de éxito)
  const [pending, start] = useTransition();

  // Resumen de los días ya cargados (de hoy en adelante), para tener el control de un vistazo.
  const loaded = Object.entries(byDate)
    .filter(([d, r]) => d >= today && r.length > 0)
    .sort(([a], [b]) => a.localeCompare(b));
  const dayLabel = (d: string) => new Intl.DateTimeFormat("es-AR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // lunes primero
  const days = new Date(year, month + 1, 0).getDate();

  function go(delta: number) {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
    setSelected(null);
  }
  function pick(date: string) {
    setSelected(date);
    setError(null);
    setMsg(null);
    const saved = byDate[date];
    const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
    // Punto de partida: lo que ya tiene ese día o, si no tiene nada, tu horario semanal como sugerencia.
    setRows(
      saved?.length
        ? saved.map((r) => ({ ...r }))
        : weekly.filter((w) => w.weekday === wd).map((w) => ({ start_time: hhmm(w.start_time), end_time: hhmm(w.end_time), slot_minutes: String(w.slot_minutes) })),
    );
  }
  const update = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  function save(clear: boolean) {
    if (!selected) return;
    setError(null);
    setMsg(null);
    const ranges: DateRange[] = [];
    if (!clear) {
      for (const r of rows) {
        const slot = Number(r.slot_minutes);
        if (!r.start_time || !r.end_time || r.start_time >= r.end_time) return setError("En cada rango, el inicio debe ser anterior al fin.");
        if (!Number.isInteger(slot) || slot <= 0) return setError("La duración del turno debe ser un número entero mayor a 0.");
        ranges.push({ start_time: r.start_time, end_time: r.end_time, slot_minutes: slot });
      }
    }
    start(async () => {
      const res = await onSaveDate(selected, ranges);
      if (!res.ok) return setError("No pudimos guardar el día. Probá de nuevo.");
      setByDate((m) => {
        const n = { ...m };
        if (ranges.length) n[selected] = ranges.map((r) => ({ ...r, slot_minutes: String(r.slot_minutes) }));
        else delete n[selected];
        return n;
      });
      if (clear) setRows([]);
      setMsg(clear ? "Ese día quedó sin turnos." : "¡Día guardado!");
    });
  }

  return (
    <MotionConfig reducedMotion="user">
      <section className="space-y-4 rounded-md border border-neutral-200 p-4">
        <div>
          <h2 className="text-sm font-semibold">Agenda a medida</h2>
          <p className="text-sm text-neutral-600">
            Elegí un día del mes y cargale sus horarios, con los rangos que quieras. Los días sin rangos no tienen turnos.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <button type="button" onClick={() => go(-1)} aria-label="Mes anterior" className="rounded-md p-1.5 hover:bg-neutral-100">
                <ChevronLeft className="size-4" />
              </button>
              <span className="text-sm font-medium">
                {MONTHS[month]} {year}
              </span>
              <button type="button" onClick={() => go(1)} aria-label="Mes siguiente" className="rounded-md p-1.5 hover:bg-neutral-100">
                <ChevronRight className="size-4" />
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-xs text-neutral-500">
              {WEEK.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {Array.from({ length: lead }).map((_, i) => (
                <span key={`b${i}`} />
              ))}
              {Array.from({ length: days }).map((_, i) => {
                const date = ymd(year, month, i + 1);
                const past = date < today;
                const custom = !!byDate[date]?.length;
                return (
                  <button
                    key={date}
                    type="button"
                    disabled={past}
                    onClick={() => pick(date)}
                    aria-label={`${i + 1} de ${MONTHS[month]}${custom ? ", con horarios" : ""}`}
                    className={cn(
                      "relative aspect-square rounded-lg text-sm transition-colors",
                      past && "cursor-not-allowed text-neutral-300",
                      !past && "hover:bg-neutral-100",
                      date === today && "font-semibold",
                      selected === date && "bg-neutral-900 text-white hover:bg-neutral-900",
                    )}
                  >
                    {i + 1}
                    {!past && custom && (
                      <span aria-hidden="true" className={cn("absolute bottom-1 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-emerald-500", selected === date && "bg-white")} />
                    )}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 flex items-center gap-1 text-xs text-neutral-500">
              <span className="size-1.5 rounded-full bg-emerald-500" /> Día con horarios
            </p>
          </div>

          <div className="min-w-0 space-y-4">
            <AnimatePresence mode="wait" initial={false}>
              {selected && (
                <motion.div
                  key={selected}
                  initial={{ opacity: 0, x: 28 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 16 }}
                  transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4"
                >
                  <h3 className="text-sm font-semibold capitalize">
                    {new Intl.DateTimeFormat("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${selected}T00:00:00Z`))}
                  </h3>
                  {rows.length === 0 && <p className="text-sm text-neutral-500">Sin rangos: ese día no tiene turnos. Agregá un rango para habilitarlo.</p>}
                  <ul className="space-y-2">
                    <AnimatePresence initial={false}>
                      {rows.map((r, i) => (
                        <motion.li
                          key={i}
                          layout
                          {...spawn}
                          className="overflow-hidden"
                        >
                          <div className="flex flex-wrap items-end gap-2 py-0.5">
                            <label className="space-y-1">
                              <span className="block text-xs text-neutral-500">Desde</span>
                              <TimeSelect className="w-28" aria-label="Desde" value={r.start_time} onChange={(v) => update(i, { start_time: v })} />
                            </label>
                            <label className="space-y-1">
                              <span className="block text-xs text-neutral-500">Hasta</span>
                              <TimeSelect className="w-28" aria-label="Hasta" value={r.end_time} onChange={(v) => update(i, { end_time: v })} />
                            </label>
                            <label className="space-y-1">
                              <span className="block text-xs text-neutral-500">Turno (min)</span>
                              <input type="number" min={1} step={1} className={input} value={r.slot_minutes} onChange={(e) => update(i, { slot_minutes: e.target.value })} />
                            </label>
                            <button type="button" aria-label="Quitar rango" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} className="rounded-md p-2 text-neutral-500 hover:bg-neutral-100">
                              <Trash2 className="size-4" />
                            </button>
                          </div>
                        </motion.li>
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
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setRows((r) => [...r, { start_time: "09:00", end_time: "13:00", slot_minutes: "30" }])} className="flex items-center gap-1 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-100">
                      <Plus className="size-4" /> Agregar rango
                    </button>
                    <button type="button" onClick={() => save(false)} disabled={pending || rows.length === 0} className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">
                      Guardar día
                    </button>
                    {byDate[selected]?.length ? (
                      <button type="button" onClick={() => save(true)} disabled={pending} className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-100 disabled:opacity-50">
                        Quitar los horarios del día
                      </button>
                    ) : null}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="rounded-xl border border-neutral-200 p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <CalendarDays className="size-4 text-neutral-500" aria-hidden="true" /> Días cargados
                {loaded.length > 0 && <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-600">{loaded.length}</span>}
              </h3>
              {loaded.length === 0 ? (
                <motion.p key="vacio" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }} className="mt-2 text-sm text-neutral-500">
                  Todavía no cargaste ningún día. Elegí uno en el calendario para empezar.
                </motion.p>
              ) : (
                <ul className="mt-2 max-h-72 overflow-y-auto pr-1">
                  <AnimatePresence initial={false}>
                  {loaded.map(([d, r]) => (
                    <motion.li key={d} layout {...spawn} className="overflow-hidden">
                      <button
                        type="button"
                        onClick={() => {
                          const [y, m] = d.split("-").map(Number);
                          setYear(y);
                          setMonth(m - 1);
                          pick(d);
                        }}
                        className={cn("flex w-full items-baseline justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-neutral-100", selected === d && "bg-neutral-100")}
                      >
                        <span className="font-medium capitalize">{dayLabel(d)}</span>
                        <span className="truncate text-xs text-neutral-600">{r.map((x) => `${x.start_time}–${x.end_time}`).join(" · ")}</span>
                      </button>
                    </motion.li>
                  ))}
                  </AnimatePresence>
                </ul>
              )}
            </div>
          </div>
        </div>
      </section>
      <SuccessModal open={!!msg} onClose={() => setMsg(null)} message={msg ?? ""} />
    </MotionConfig>
  );
}
