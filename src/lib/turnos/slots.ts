import { zonedTimeToUtc } from "@/lib/time/zone";
import type { Availability, TimeOff, ApptSpan } from "./types";

export type Slot = { starts_at: string; ends_at: string };

/**
 * Convenciones:
 * - `Availability.weekday`: 0 = domingo ... 6 = sábado (igual que src/lib/bot/hours.ts).
 * - Disponibilidad, time_off y límites de día son hora LOCAL del club (`tz`);
 *   cada slot se convierte a UTC recién al final con `zonedTimeToUtc`.
 * - Solapes semiabiertos [inicio, fin), igual que el tstzrange '[)' de la exclusion constraint:
 *   un turno 09:20-09:40 NO bloquea el slot 09:40-10:00.
 * - Solo bloquean turnos con status distinto de 'cancelado' y 'ausente'.
 * - Entrada inválida (end <= start, slot_minutes <= 0) => 0 slots.
 */

const INACTIVE = new Set(["cancelado", "ausente"]);

function toMin(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
function fmt(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}
function overlaps(aS: number, aE: number, bS: number, bE: number): boolean {
  return aS < bE && bS < aE;
}
function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

export function generateSlots(p: {
  availability: Availability[];
  timeOff: TimeOff[];
  appointments: ApptSpan[];
  dateRange: { from: string; to: string };
  tz: string;
}): Slot[] {
  const active = p.appointments
    .filter((a) => !INACTIVE.has(a.status))
    .map((a) => ({ s: Date.parse(a.starts_at), e: Date.parse(a.ends_at) }));
  const out: { s: number; e: number }[] = [];

  for (const date of eachDate(p.dateRange.from, p.dateRange.to)) {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const offs = p.timeOff
      .filter((o) => o.date === date)
      .map((o) => (o.start_time == null || o.end_time == null ? [0, 24 * 60] : [toMin(o.start_time), toMin(o.end_time)]));

    // Un día con rangos propios (agenda a medida) ofrece solo esos; si no, rige el horario semanal.
    const custom = p.availability.filter((a) => a.date === date);
    const ofDay = custom.length > 0 ? custom : p.availability.filter((a) => !a.date && a.weekday === weekday);
    for (const av of ofDay) {
      const start = toMin(av.start_time);
      const end = toMin(av.end_time);
      const step = av.slot_minutes;
      if (!Number.isInteger(step) || step <= 0 || !(end > start)) continue;
      for (let m = start; m + step <= end; m += step) {
        if (offs.some(([s, e]) => overlaps(m, m + step, s, e))) continue;
        const s = zonedTimeToUtc({ date, time: fmt(m) }, p.tz).getTime();
        const e = s + step * 60_000;
        if (active.some((a) => overlaps(s, e, a.s, a.e))) continue;
        out.push({ s, e });
      }
    }
  }
  out.sort((a, b) => a.s - b.s || a.e - b.e);
  const uniq = out.filter((x, i) => i === 0 || x.s !== out[i - 1].s || x.e !== out[i - 1].e);
  return uniq.map((x) => ({ starts_at: new Date(x.s).toISOString(), ends_at: new Date(x.e).toISOString() }));
}

function localDate(ms: number, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(ms),
  );
}

export function canBookSlot(p: {
  startsAt: string;
  durationMin: number;
  availability: Availability[];
  timeOff: TimeOff[];
  appointments: ApptSpan[];
  tz: string;
}): { ok: boolean; reason?: string } {
  const ms = Date.parse(p.startsAt);
  if (Number.isNaN(ms)) return { ok: false, reason: "Fecha inválida" };
  const iso = new Date(ms).toISOString();
  const date = localDate(ms, p.tz);
  const dateRange = { from: date, to: date };
  const matches = (s: Slot) => s.starts_at === iso && Date.parse(s.ends_at) - Date.parse(s.starts_at) === p.durationMin * 60_000;

  const grid = generateSlots({ availability: p.availability, timeOff: [], appointments: [], dateRange, tz: p.tz });
  if (!grid.some(matches)) return { ok: false, reason: "Horario fuera de la agenda del médico" };

  const noOff = generateSlots({ availability: p.availability, timeOff: p.timeOff, appointments: [], dateRange, tz: p.tz });
  if (!noOff.some(matches)) return { ok: false, reason: "El médico no atiende en ese horario (bloqueo)" };

  const free = generateSlots({ availability: p.availability, timeOff: p.timeOff, appointments: p.appointments, dateRange, tz: p.tz });
  if (!free.some(matches)) return { ok: false, reason: "El horario ya está ocupado" };
  return { ok: true };
}
