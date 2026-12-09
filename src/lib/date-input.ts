// Fecha escrita a mano («dd/mm/aaaa») para los calendarios. Puro: sin Date del navegador salvo para validar el día real.

export const MIN_DATE_YEAR = 1900;

/** Solo dígitos (hasta 8) con las barras puestas solas: «15031985» → «15/03/1985». */
export function maskDate(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

export type Ymd = { y: number; m: number; d: number };

/** «dd/mm/aaaa» → fecha real (m de 0 a 11) o null si está incompleta, no existe (31/02) o el año queda fuera de rango. */
export function parseDmy(text: string, maxYear = 2100): Ymd | null {
  const mt = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!mt) return null;
  const d = Number(mt[1]);
  const m = Number(mt[2]) - 1;
  const y = Number(mt[3]);
  if (y < MIN_DATE_YEAR || y > maxYear) return null;
  const dt = new Date(y, m, d);
  return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d ? { y, m, d } : null;
}
