/**
 * Horario de atención.
 * - `days`: 0=domingo ... 6=sábado; `null` (o día ausente) = cerrado.
 * - Zona horaria: se resuelve con Intl (sin librerías) convirtiendo `now` a
 *   día de semana + minutos del día en `cfg.tz`; independiente de la tz del servidor.
 * - No soporta ventanas que cruzan medianoche (close < open) ni "24:00"; usar 00:00-23:59
 *   o partir en dos días. Una ventana invertida nunca matchea (cerrado).
 * - Bordes: apertura INCLUSIVA, cierre EXCLUSIVO ([open, close)).
 */
export type BusinessHours = {
  tz: string;
  days: Record<number, { open: string; close: string } | null>;
};

const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
}

function localParts(now: Date, tz: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  return { day: WEEKDAY[get("weekday")] ?? 0, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

export function isWithinBusinessHours(now: Date, cfg: BusinessHours): boolean {
  const { day, minutes } = localParts(now, cfg.tz);
  const win = cfg.days[day];
  if (!win) return false;
  return minutes >= toMinutes(win.open) && minutes < toMinutes(win.close);
}

const DAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** Resumen legible para el mensaje al usuario, p. ej. "lunes a viernes de 09:00 a 18:00 h". */
export function describeBusinessHours(cfg: BusinessHours): string {
  const groups: { from: number; to: number; open: string; close: string }[] = [];
  for (let d = 1; d <= 7; d++) {
    const w = cfg.days[d % 7];
    if (!w) continue;
    const last = groups[groups.length - 1];
    if (last && last.to === d - 1 && last.open === w.open && last.close === w.close) last.to = d;
    else groups.push({ from: d, to: d, open: w.open, close: w.close });
  }
  return groups
    .map((g) => {
      const days =
        g.from === g.to ? DAY_NAMES[g.from % 7] : `${DAY_NAMES[g.from % 7]} a ${DAY_NAMES[g.to % 7]}`;
      return `${days} de ${g.open} a ${g.close} h`;
    })
    .join(", ");
}
