"use client";

import { useEffect, useRef, useState } from "react";
import {
  Calendar as CalIcon,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";

const MONTHS = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];
const DOW = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];

function pad(n: number) {
  return String(n).padStart(2, "0");
}
function fmt(d: Date) {
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
function buildCells(year: number, month: number): (Date | null)[] {
  const firstDow = (new Date(year, month, 1).getDay() + 6) % 7; // lunes = 0
  const total = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = Array.from({ length: firstDow }, () => null);
  for (let d = 1; d <= total; d++) cells.push(new Date(year, month, d));
  return cells;
}

type Props = {
  value: Date | null;
  onChange: (d: Date) => void;
  placeholder?: string;
  /** Fecha máxima seleccionable (p.ej. hoy). */
  max?: Date;
  id?: string;
  invalid?: boolean;
  describedBy?: string;
};

export function DatePicker({ value, onChange, placeholder = "Elegí una fecha", max, id, invalid, describedBy }: Props) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => value ?? new Date(2000, 0, 1));
  const ref = useRef<HTMLDivElement>(null);
  const today = max ?? new Date();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const y = view.getFullYear();
  const m = view.getMonth();
  const shift = (dy: number, dm: number) => setView(new Date(y + dy, m + dm, 1));
  const navBtn =
    "flex size-8 items-center justify-center rounded-md text-pub-on-night-dim transition hover:bg-pub-night hover:text-pub-lime";

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        id={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between max-md:justify-center max-md:gap-3 rounded-md border border-pub-line-dark bg-pub-night px-3 py-2.5 text-left text-base text-pub-on-night transition hover:border-pub-lime/60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pub-lime aria-[invalid=true]:border-red-500"
      >
        <span className={value ? "" : "text-pub-on-night-dim/70"}>
          {value ? fmt(value) : placeholder}
        </span>
        <CalIcon className="size-4 text-pub-on-night-dim" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Calendario"
          className="absolute left-0 z-30 mt-2 w-[18rem] max-md:left-1/2 max-md:-translate-x-1/2 rounded-xl border border-pub-line-dark bg-pub-night-2 p-3 shadow-2xl shadow-black/50"
        >
          <div className="flex items-center justify-between">
            <div className="flex gap-0.5">
              <button type="button" aria-label="Año anterior" className={navBtn} onClick={() => shift(-1, 0)}>
                <ChevronsLeft className="size-4" />
              </button>
              <button type="button" aria-label="Mes anterior" className={navBtn} onClick={() => shift(0, -1)}>
                <ChevronLeft className="size-4" />
              </button>
            </div>
            <span className="text-sm font-semibold text-pub-on-night">
              {MONTHS[m]} {y}
            </span>
            <div className="flex gap-0.5">
              <button type="button" aria-label="Mes siguiente" className={navBtn} onClick={() => shift(0, 1)}>
                <ChevronRight className="size-4" />
              </button>
              <button type="button" aria-label="Año siguiente" className={navBtn} onClick={() => shift(1, 0)}>
                <ChevronsRight className="size-4" />
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-pub-on-night-dim">
            {DOW.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {buildCells(y, m).map((cell, i) => {
              if (!cell) return <span key={i} />;
              const disabled = cell > today;
              const selected = value ? sameDay(cell, value) : false;
              return (
                <button
                  key={i}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    onChange(cell);
                    setOpen(false);
                  }}
                  className={`flex size-9 items-center justify-center rounded-md text-sm transition disabled:cursor-not-allowed disabled:opacity-30 ${
                    selected
                      ? "bg-pub-lime font-semibold text-pub-night"
                      : "text-pub-on-night hover:bg-pub-night hover:text-pub-lime"
                  }`}
                >
                  {cell.getDate()}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function ageFromDate(d: Date): number {
  const t = new Date();
  let a = t.getFullYear() - d.getFullYear();
  const m = t.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && t.getDate() < d.getDate())) a--;
  return a;
}
