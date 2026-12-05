"use client";

import { useMemo, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  /** "YYYY-MM-DD". Controlado; si se omite usa estado propio (con defaultValue). */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Genera un <input type="hidden"> para <form> nativos. */
  name?: string;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Permite "Borrar" (deja el valor vacío). Por defecto sí. */
  clearable?: boolean;
  "aria-label"?: string;
  className?: string;
};

const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

function parse(iso: string | undefined): { y: number; m: number; d: number } | null {
  const mt = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!mt) return null;
  return { y: +mt[1], m: +mt[2] - 1, d: +mt[3] };
}

const monthFmt = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric" });
const WEEKDAYS = ["L", "M", "M", "J", "V", "S", "D"];

function todayIso() {
  const t = new Date();
  return toIso(t.getFullYear(), t.getMonth(), t.getDate());
}

// Selector de fecha con la estética del panel (reemplaza <input type="date">).
export function DatePicker({
  value,
  defaultValue = "",
  onChange,
  name,
  id,
  placeholder = "dd/mm/aaaa",
  disabled,
  clearable = true,
  "aria-label": ariaLabel,
  className,
}: Props) {
  const [inner, setInner] = useState(defaultValue);
  const current = value ?? inner;
  const sel = parse(current);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => {
    const b = parse(current) ?? parse(todayIso())!;
    return { y: b.y, m: b.m };
  });

  function commit(next: string) {
    setInner(next);
    onChange?.(next);
    setOpen(false);
  }

  // Grilla de 6 semanas, lunes primero.
  const cells = useMemo(() => {
    const first = new Date(view.y, view.m, 1);
    const offset = (first.getDay() + 6) % 7;
    return Array.from({ length: 42 }, (_, i) => {
      const dt = new Date(view.y, view.m, 1 - offset + i);
      return {
        iso: toIso(dt.getFullYear(), dt.getMonth(), dt.getDate()),
        day: dt.getDate(),
        outside: dt.getMonth() !== view.m,
      };
    });
  }, [view]);

  const today = todayIso();
  const shift = (delta: number) =>
    setView((v) => {
      const d = new Date(v.y, v.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });

  const label = sel ? `${pad(sel.d)}/${pad(sel.m + 1)}/${sel.y}` : "";
  const monthLabel = monthFmt.format(new Date(view.y, view.m, 1));

  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        if (o) {
          const b = parse(current) ?? parse(today)!;
          setView({ y: b.y, m: b.m });
        }
        setOpen(o);
      }}
    >
      {name ? <input type="hidden" name={name} value={current} /> : null}
      <Popover.Trigger
        id={id}
        disabled={disabled}
        aria-label={ariaLabel}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-left text-sm outline-none transition-[border-color,box-shadow]",
          "hover:border-neutral-400 focus-visible:border-neutral-900 focus-visible:ring-3 focus-visible:ring-neutral-900/10",
          "data-[popup-open]:border-neutral-900 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
      >
        <span className={cn(!label && "text-neutral-500")}>{label || placeholder}</span>
        <CalendarDays className="size-4 shrink-0 text-neutral-500" aria-hidden />
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="start" className="z-[70] outline-none">
          <Popover.Popup
            className={cn(
              "admin-theme w-[17.5rem] origin-[var(--transform-origin)] rounded-xl border border-neutral-200 bg-white p-3 shadow-[0_12px_32px_-12px_color-mix(in_srgb,var(--color-pub-green-800)_35%,transparent)] outline-none",
              "transition-[opacity,transform] duration-150 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0",
            )}
          >
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => shift(-1)}
                aria-label="Mes anterior"
                className="flex size-8 items-center justify-center rounded-md text-neutral-600 hover:bg-neutral-100"
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="text-sm font-medium capitalize text-neutral-950" aria-live="polite">
                {monthLabel}
              </span>
              <button
                type="button"
                onClick={() => shift(1)}
                aria-label="Mes siguiente"
                className="flex size-8 items-center justify-center rounded-md text-neutral-600 hover:bg-neutral-100"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 text-center text-xs text-neutral-500">
              {WEEKDAYS.map((w, i) => (
                <span key={i} className="py-1">{w}</span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-0.5">
              {cells.map((c) => {
                const selected = c.iso === current;
                return (
                  <button
                    key={c.iso}
                    type="button"
                    onClick={() => commit(c.iso)}
                    aria-pressed={selected}
                    aria-label={c.iso}
                    className={cn(
                      "flex size-9 items-center justify-center rounded-md text-sm outline-none transition-colors",
                      "focus-visible:ring-2 focus-visible:ring-neutral-900/30",
                      selected
                        ? "bg-neutral-900 font-medium text-white"
                        : c.outside
                          ? "text-neutral-400 hover:bg-neutral-100"
                          : "text-neutral-950 hover:bg-neutral-100",
                      !selected && c.iso === today && "ring-1 ring-inset ring-neutral-400",
                    )}
                  >
                    {c.day}
                  </button>
                );
              })}
            </div>

            <div className="mt-2 flex items-center justify-between border-t border-neutral-100 pt-2 text-sm">
              {clearable ? (
                <button
                  type="button"
                  onClick={() => commit("")}
                  className="rounded-md px-2 py-1 text-neutral-600 hover:bg-neutral-100"
                >
                  Borrar
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => commit(today)}
                className="rounded-md px-2 py-1 font-medium text-neutral-900 hover:bg-neutral-100"
              >
                Hoy
              </button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
