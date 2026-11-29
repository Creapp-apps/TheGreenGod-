import type { Slot } from "@/lib/turnos/slots";

// Duplicado a propósito: "@/lib/time/zone" arrastra código server-only.
const DEFAULT_TZ = "America/Argentina/Buenos_Aires";

export type DayGroup = { key: string; label: string; slots: { slot: Slot; time: string }[] };

/** Minutos entre inicio y fin del slot (0 si es inválido). */
export function slotDurationMin(slot: Slot): number {
  const d = (Date.parse(slot.ends_at) - Date.parse(slot.starts_at)) / 60_000;
  return Number.isFinite(d) && d > 0 ? Math.round(d) : 0;
}

/** Fecha local YYYY-MM-DD de un instante en la zona dada. */
export function localDateKey(ms: number, tz: string = DEFAULT_TZ): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

/** Agrupa slots por día local (orden cronológico), con etiqueta es-AR. */
export function groupSlotsByDay(slots: Slot[], tz: string = DEFAULT_TZ): DayGroup[] {
  const dayFmt = new Intl.DateTimeFormat("es-AR", {
    timeZone: tz,
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const timeFmt = new Intl.DateTimeFormat("es-AR", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const sorted = [...slots].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const groups = new Map<string, DayGroup>();
  for (const slot of sorted) {
    const ms = Date.parse(slot.starts_at);
    if (!Number.isFinite(ms)) continue;
    const key = localDateKey(ms, tz);
    let g = groups.get(key);
    if (!g) {
      const label = dayFmt.format(new Date(ms));
      g = { key, label: label.charAt(0).toUpperCase() + label.slice(1), slots: [] };
      groups.set(key, g);
    }
    g.slots.push({ slot, time: timeFmt.format(new Date(ms)) });
  }
  return [...groups.values()];
}

/** Rango [hoy, hoy+days] en fechas locales YYYY-MM-DD. */
export function bookingRange(days: number, nowMs: number = Date.now(), tz: string = DEFAULT_TZ) {
  return { from: localDateKey(nowMs, tz), to: localDateKey(nowMs + days * 86_400_000, tz) };
}
