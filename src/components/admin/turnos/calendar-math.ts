import type { ApptStatus } from "@/lib/turnos/types";
import { dayKey } from "./helpers";

export type View = "dia" | "3dias" | "semana" | "mes";

const DAY_MS = 86_400_000;
const VIEWS: View[] = ["dia", "3dias", "semana", "mes"];

export function isValidDate(s?: string): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}

export function parseView(v?: string): View {
  return VIEWS.includes(v as View) ? (v as View) : "semana";
}

const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => fromMs(toMs(d) + n * DAY_MS);
/** Lunes de la semana de `d` (lunes = inicio). */
const mondayOf = (d: string) => addDays(d, -((new Date(toMs(d)).getUTCDay() + 6) % 7));

export function visibleRange(view: View, anchor: string): { from: string; to: string } {
  if (view === "dia") return { from: anchor, to: anchor };
  if (view === "3dias") return { from: anchor, to: addDays(anchor, 2) };
  if (view === "semana") {
    const from = mondayOf(anchor);
    return { from, to: addDays(from, 6) };
  }
  const first = `${anchor.slice(0, 7)}-01`;
  const last = fromMs(Date.UTC(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)), 0));
  return { from: mondayOf(first), to: addDays(mondayOf(last), 6) };
}

export function shiftAnchor(view: View, anchor: string, dir: -1 | 1): string {
  if (view === "dia") return addDays(anchor, dir);
  if (view === "3dias") return addDays(anchor, 3 * dir);
  if (view === "semana") return addDays(anchor, 7 * dir);
  return fromMs(Date.UTC(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)) - 1 + dir, 1));
}

export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = toMs(from); t <= toMs(to); t += DAY_MS) out.push(fromMs(t));
  return out;
}

const fmtUtc = (d: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", ...opts }).format(new Date(toMs(d)));

export function rangeTitle(view: View, anchor: string): string {
  if (view === "mes") return fmtUtc(anchor, { month: "long", year: "numeric" });
  const { from, to } = visibleRange(view, anchor);
  if (from === to) return fmtUtc(from, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const a = fmtUtc(from, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
  const b = fmtUtc(to, { day: "numeric", month: "short", year: "numeric" });
  return `${a} – ${b}`;
}

export function minutesOfDay(iso: string, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

type Span = { starts_at: string; ends_at: string };

export function blockPosition(
  a: Span,
  day: string,
  tz: string,
  grid: { startHour: number; endHour: number },
  pxPerHour: number,
): { top: number; height: number } | null {
  if (dayKey(a.starts_at, tz) !== day) return null;
  const gridStart = grid.startHour * 60;
  const gridEnd = grid.endHour * 60;
  const start = Math.max(minutesOfDay(a.starts_at, tz), gridStart);
  const dur = Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60_000);
  const end = Math.min(minutesOfDay(a.starts_at, tz) + dur, gridEnd);
  if (end <= start) return null;
  return { top: ((start - gridStart) * pxPerHour) / 60, height: ((end - start) * pxPerHour) / 60 };
}

export function gridHours(
  items: Span[],
  tz: string,
  min: { startHour: number; endHour: number } = { startHour: 8, endHour: 20 },
): { startHour: number; endHour: number } {
  let { startHour, endHour } = min;
  for (const it of items) {
    const s = minutesOfDay(it.starts_at, tz);
    const dur = Math.round((Date.parse(it.ends_at) - Date.parse(it.starts_at)) / 60_000);
    startHour = Math.min(startHour, Math.floor(s / 60));
    endHour = Math.max(endHour, Math.min(24, Math.ceil((s + dur) / 60)));
  }
  return { startHour, endHour };
}

export function layoutOverlaps<T extends Span>(items: T[]): { item: T; col: number; cols: number }[] {
  const sorted = [...items].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const out: { item: T; col: number; cols: number }[] = [];
  let cluster: { item: T; col: number; end: number }[] = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    const cols = Math.max(1, ...cluster.map((c) => c.col + 1));
    for (const c of cluster) out.push({ item: c.item, col: c.col, cols });
    cluster = [];
  };
  for (const item of sorted) {
    const s = Date.parse(item.starts_at);
    const e = Date.parse(item.ends_at);
    if (s >= clusterEnd) {
      flush();
      clusterEnd = -Infinity;
    }
    const used = new Set(cluster.filter((c) => c.end > s).map((c) => c.col));
    let col = 0;
    while (used.has(col)) col++;
    cluster.push({ item, col, end: e });
    clusterEnd = Math.max(clusterEnd, e);
  }
  flush();
  return out;
}

export const STATUS_STYLE: Record<ApptStatus, string> = {
  pendiente_pago: "border-amber-500 bg-amber-400 font-medium text-amber-950",
  confirmado: "border-emerald-700 bg-emerald-600 text-white",
  atendido: "border-slate-400 bg-slate-200 text-slate-800",
  cancelado: "border-neutral-200 bg-neutral-100 text-neutral-500 line-through",
  ausente: "border-neutral-200 bg-neutral-100 text-neutral-500",
};
