import { cn } from "@/lib/utils";

/** Gráfico de barras verticales redondeadas. `value` va de 0 a 1; alterna verde claro/oscuro. */
export function BarChart({ bars, label }: { bars: { label: string; value: number }[]; label: string }) {
  return (
    <figure role="img" aria-label={label} className="rounded-2xl border border-m-line px-4 pb-3 pt-4">
      <div className="flex h-[210px] items-end justify-between">
        {bars.map((b, i) => (
          <div key={`${b.label}-${i}`} className="flex w-5 flex-col items-center gap-2">
            <div className="flex h-[168px] w-full items-end rounded-full bg-m-surface">
              <div
                className={cn("w-full rounded-full", i % 2 ? "bg-m-primary-dark" : "bg-m-primary")}
                style={{ height: `${Math.round(Math.min(1, Math.max(0, b.value)) * 100)}%` }}
              />
            </div>
            <span className="origin-top-left -rotate-45 text-[10px] text-m-subtle">{b.label}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

/** Anillo de progreso con valor al centro (Insights). `progress` de 0 a 1. */
export function RingProgress({ progress, value, caption }: { progress: number; value: string; caption: string }) {
  const r = 120;
  const c = 2 * Math.PI * r;
  const p = Math.min(1, Math.max(0, progress));
  return (
    <div className="relative mx-auto size-[250px]" role="img" aria-label={`${value}, ${caption}`}>
      <svg viewBox="0 0 250 250" className="size-full -rotate-90">
        <circle cx="125" cy="125" r={r} fill="none" strokeWidth="4" className="stroke-m-line" />
        <circle
          cx="125"
          cy="125"
          r={r}
          fill="none"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p)}
          className="stroke-m-primary"
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <p className="text-3xl font-medium text-m-primary">{value}</p>
        <p className="mt-1 text-xs text-m-subtle">{caption}</p>
      </div>
    </div>
  );
}

const DAYS = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sa", "Do"];

/** Calendario mensual con encabezado verde. Semana desde el lunes; días fuera del mes en gris. */
export function MonthCalendar({
  year,
  month,
  selectedDay,
  onSelect,
}: {
  year: number;
  /** 0-11. */
  month: number;
  selectedDay?: number;
  onSelect?: (date: Date) => void;
}) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => new Date(year, month, 1 - offset + i));
  const rows = cells[35].getMonth() === month ? 6 : 5;
  const title = new Intl.DateTimeFormat("es-AR", { month: "long" }).format(first);
  return (
    <div>
      <div className="bg-m-primary px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] text-center text-white">
        <h1 className="font-pub-serif text-[30px] font-semibold capitalize leading-9">{title}</h1>
        <div className="mt-5 grid grid-cols-7 text-sm">
          {DAYS.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
      </div>
      <div role="grid" aria-label={`${title} ${year}`} className="grid grid-cols-7 gap-y-1 px-1 py-4">
        {cells.slice(0, rows * 7).map((d) => {
          const inMonth = d.getMonth() === month;
          const selected = inMonth && d.getDate() === selectedDay;
          return (
            <button
              key={d.toISOString()}
              type="button"
              role="gridcell"
              aria-selected={selected}
              disabled={!inMonth}
              onClick={() => onSelect?.(d)}
              className={cn(
                "mx-auto grid size-11 place-items-center rounded-full text-base focus-visible:outline-2 focus-visible:outline-m-primary",
                !inMonth && "text-m-line",
                selected && "bg-m-primary-tint font-bold text-m-primary",
              )}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}
