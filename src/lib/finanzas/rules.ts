// Reglas puras de Finanzas (sin base de datos), para poder probarlas.

/** "15.000,50" | "15000.5" | "$ 15000" -> 15000.5 | null si no es un monto válido (> 0). */
export function parseAmount(raw: string | number | null | undefined): number | null {
  return parsePositive(raw, 2);
}

/** Monto que entra a caja al cobrar una cuota: como parseAmount, pero acepta 0 (la expensa la cubre el crédito del alta; el RPC valida que haya crédito). */
export function parseCashAmount(raw: string | number | null | undefined): number | null {
  if (typeof raw === "number" ? raw === 0 : /^\s*0+([.,]0+)?\s*$/.test(raw ?? "")) return 0;
  return parseAmount(raw);
}

/** Cantidad de stock (hasta 3 decimales, p. ej. "2,5" kg). Mismo formato que parseAmount. */
export function parseQuantity(raw: string | number | null | undefined): number | null {
  return parsePositive(raw, 3);
}

function parsePositive(raw: string | number | null | undefined, decimals: number): number | null {
  const f = 10 ** decimals;
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? Math.round(raw * f) / f : null;
  if (!raw) return null;
  let s = raw.replace(/[^\d.,-]/g, "");
  if (!s || s.includes("-")) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    // El separador decimal es el último de los dos.
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    s = s.replace(",", ".");
  } else if (lastDot >= 0) {
    // "15.000" (miles, 3 dígitos tras el punto) vs "15.5" (decimal).
    const after = s.length - lastDot - 1;
    if (after === 3 && s.indexOf(".") === lastDot) s = s.replace(".", "");
  }
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * f) / f : null;
}

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isPeriod = (s: string): boolean => PERIOD_RE.test(s);
export const isIsoDate = (s: string): boolean => DATE_RE.test(s) && !Number.isNaN(Date.parse(s));

/** Período "YYYY-MM" de una fecha (o de hoy). */
export function periodOf(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Suma n meses a un período. */
export function addMonths(period: string, n: number): string {
  const [y, m] = period.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export function periodLabel(period: string): string {
  const [y, m] = period.split("-").map(Number);
  return `${MONTHS[m - 1] ?? period} ${y}`;
}

export type FeeStatus = "al_dia" | "vence_pronto" | "en_mora" | "sin_cuota";

/** Estados de socio que entran a la lista de Cuotas: los activos y los que están en alta (para cobrarles la primera expensa). */
export const CUOTAS_MEMBER_STATUSES = ["activo", "en_alta"] as const;

/**
 * Estado de la cuota de un socio activo para un período.
 *  - pagado el período -> al_dia
 *  - sin monto de cuota configurado -> sin_cuota
 *  - vencimiento ya pasado -> en_mora
 *  - vence dentro de `soonDays` -> vence_pronto
 *  - resto -> al_dia
 */
export function feeStatus(args: {
  paid: boolean;
  feeAmount: number | null;
  nextDueDate: string | null;
  today?: string;
  soonDays?: number;
}): FeeStatus {
  if (args.paid) return "al_dia";
  if (!args.feeAmount) return "sin_cuota";
  const today = args.today ?? new Date().toISOString().slice(0, 10);
  if (!args.nextDueDate) return "vence_pronto";
  if (args.nextDueDate < today) return "en_mora";
  const soon = new Date(today);
  soon.setDate(soon.getDate() + (args.soonDays ?? 7));
  return args.nextDueDate <= soon.toISOString().slice(0, 10) ? "vence_pronto" : "al_dia";
}

export const FEE_STATUS_LABEL: Record<FeeStatus, string> = {
  al_dia: "Al día",
  vence_pronto: "Vence pronto",
  en_mora: "En mora",
  sin_cuota: "Sin cuota definida",
};

/** Traduce errores de las funciones SQL de finanzas. */
export function financeErrorMessage(err: { code?: string; message?: string } | null | undefined): string {
  const m = err?.message ?? "";
  if (err?.code === "23505" && /member_payments/.test(m)) return "Ese mes ya está pagado para este socio.";
  if (err?.code === "42501" || /forbidden/.test(m)) return "No tenés permiso para esta acción.";
  if (/same_account/.test(m)) return "Elegí dos cajas distintas.";
  if (/invalid_amount/.test(m)) return "El monto debe ser mayor a cero (salvo que el crédito del alta cubra la cuota).";
  if (/invalid_period/.test(m)) return "El período no es válido.";
  if (/member_not_found/.test(m)) return "No se encontró el socio.";
  if (/no_items/.test(m)) return "Agregá al menos un insumo a la compra.";
  if (err?.code === "23505") return "Ya existe uno con ese nombre.";
  return "No se pudo guardar. Probá de nuevo.";
}

export const formatMoney = (n: number): string =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 2 }).format(n);

export const UNITS = ["unidad", "kg", "g", "l", "ml"] as const;
export type Unit = (typeof UNITS)[number];
export const isUnit = (u: string): u is Unit => (UNITS as readonly string[]).includes(u);

/** Cantidad legible: "2,5 kg", "10 unidad". */
export function formatQty(n: number, unit: string): string {
  return `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 }).format(n)} ${unit}`;
}
