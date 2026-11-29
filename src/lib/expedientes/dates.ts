const DAY_MS = 86_400_000

function parseYmd(s: string): [number, number, number] {
  const [y, m, d] = s.split('-').map(Number)
  return [y, m, d]
}

function fmt(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** approvedAt (YYYY-MM-DD) + 3 años. Si el día no existe (29-feb), clamp al último día del mes. */
export function computeExpiry(approvedAt: string): string {
  const [y, m, d] = parseYmd(approvedAt)
  const ty = y + 3
  const lastDay = new Date(Date.UTC(ty, m, 0)).getUTCDate()
  return fmt(ty, m, Math.min(d, lastDay))
}

function minusDays(ymd: string, days: number): string {
  const [y, m, d] = parseYmd(ymd)
  const t = new Date(Date.UTC(y, m - 1, d) - days * DAY_MS)
  return fmt(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
}

/** [expiresAt − 60 días, expiresAt − 30 días]. */
export function renewalReminderDates(expiresAt: string): string[] {
  return [minusDays(expiresAt, 60), minusDays(expiresAt, 30)]
}

/** Fecha YYYY-MM-DD de "hoy" en `tz`. */
export function todayInTz(now: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}
