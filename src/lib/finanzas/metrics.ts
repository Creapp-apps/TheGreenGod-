import type { Channel, DeliveryMode, PaymentMethod, SourceType } from "./ledger";

// Agregaciones del libro contable para métricas, últimas operaciones y reportes. Lógica pura sobre filas ya cargadas.
export type Origin = SourceType | "transferencia";

export type LedgerRow = {
  id: string;
  /** yyyy-mm-dd */
  occurredOn: string;
  kind: "ingreso" | "egreso";
  amount: number;
  accountId: string;
  accountName: string;
  categoryName: string | null;
  accountingCode: string | null;
  accountingName: string | null;
  origin: Origin;
  memberId: string | null;
  memberName: string | null;
  description: string | null;
  channel: Channel | null;
  deliveryMode: DeliveryMode | null;
  paymentMethod: PaymentMethod | null;
  province: string | null;
  locality: string | null;
  /** id del pedido/donación/etc. que originó el movimiento, si lo hay */
  sourceId: string | null;
};

export type Summary = {
  ingresos: number;
  egresos: number;
  neto: number;
  porCuenta: Record<string, number>;
  porCanal: Record<Channel | "sin_dato", number>;
  porModoEntrega: Record<DeliveryMode | "sin_dato", number>;
  porCategoria: { name: string; kind: "ingreso" | "egreso"; total: number }[];
  porOrigen: Record<string, number>;
  ticketPromedioPedidos: number;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Totales de un período. Las transferencias entre cajas propias no cuentan. Una reversa (devolución) resta de los
 * ingresos y no se suma a los egresos: «ingresos» es lo que quedó cobrado.
 */
export function summarize(rows: readonly LedgerRow[], range: { from: string; to: string }): Summary {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const reversedIds = new Set(rows.filter((r) => r.origin === "reversa" && r.sourceId).map((r) => r.sourceId as string));
  const inRange = rows.filter((r) => r.occurredOn >= range.from && r.occurredOn <= range.to && r.origin !== "transferencia");
  let ingresos = 0;
  let egresos = 0;
  const porCuenta: Record<string, number> = {};
  const porCanal: Summary["porCanal"] = { digital: 0, sede: 0, sin_dato: 0 };
  const porModoEntrega: Summary["porModoEntrega"] = { envio: 0, retiro: 0, sin_dato: 0 };
  const cats = new Map<string, { name: string; kind: "ingreso" | "egreso"; total: number }>();
  const porOrigen: Record<string, number> = {};
  const pedidos: number[] = [];

  for (const r of inRange) {
    const signed = r.kind === "ingreso" ? r.amount : -r.amount;
    porCuenta[r.accountName] = (porCuenta[r.accountName] ?? 0) + signed;
    porOrigen[r.origin] = (porOrigen[r.origin] ?? 0) + signed;
    if (r.origin === "reversa") {
      // La devolución resta donde sumó el cobro original (su canal y su modo de entrega).
      const orig = r.sourceId ? byId.get(r.sourceId) : undefined;
      ingresos -= r.amount;
      porCanal[orig?.channel ?? r.channel ?? "sin_dato"] -= r.amount;
      if (orig?.origin === "pedido") porModoEntrega[orig.deliveryMode ?? "sin_dato"] -= r.amount;
      continue;
    }
    if (r.kind === "ingreso") {
      ingresos += r.amount;
      porCanal[r.channel ?? "sin_dato"] += r.amount;
      if (r.origin === "pedido") {
        porModoEntrega[r.deliveryMode ?? "sin_dato"] += r.amount;
        if (!reversedIds.has(r.id)) pedidos.push(r.amount);
      }
    } else egresos += r.amount;
    const key = `${r.kind}|${r.categoryName ?? "Sin categoría"}`;
    const c = cats.get(key) ?? { name: r.categoryName ?? "Sin categoría", kind: r.kind, total: 0 };
    c.total += r.amount;
    cats.set(key, c);
  }
  const round = <T extends Record<string, number>>(o: T): T => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, r2(v)])) as T;
  return {
    ingresos: r2(ingresos),
    egresos: r2(egresos),
    neto: r2(ingresos - egresos),
    porCuenta: round(porCuenta),
    porCanal: round(porCanal),
    porModoEntrega: round(porModoEntrega),
    porCategoria: [...cats.values()].map((c) => ({ ...c, total: r2(c.total) })).sort((a, b) => b.total - a.total),
    porOrigen: round(porOrigen),
    ticketPromedioPedidos: pedidos.length ? r2(pedidos.reduce((s, n) => s + n, 0) / pedidos.length) : 0,
  };
}

/** Saca las devoluciones y los movimientos que ya fueron devueltos (para contar solo lo que sigue cobrado). */
export function excludeReversed(rows: readonly LedgerRow[]): LedgerRow[] {
  const reversed = new Set(rows.filter((r) => r.origin === "reversa" && r.sourceId).map((r) => r.sourceId as string));
  return rows.filter((r) => r.origin !== "reversa" && !reversed.has(r.id));
}

/** Las n operaciones más recientes (sin transferencias internas), la más nueva primero. */
export function lastOperations(rows: readonly LedgerRow[], n: number): LedgerRow[] {
  return [...rows].sort((a, b) => (a.occurredOn < b.occurredOn ? 1 : a.occurredOn > b.occurredOn ? -1 : 0)).slice(0, n);
}

/** Celda de CSV: comillas si hace falta y, si empieza con = + - @ (o tab/CR), un apóstrofo para que Excel no la ejecute como fórmula. */
export const esc = (raw: string) => {
  const v = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};
const money = (n: number) => n.toFixed(2).replace(".", ",");
const fmtDate = (iso: string) => iso.split("-").reverse().join("/");

/** CSV para Excel en español (separador «;», coma decimal, UTF-8 con BOM). */
export function toCsv(rows: readonly LedgerRow[]): string {
  const head = ["Fecha", "Tipo", "Monto", "Caja", "Categoría", "Imputación", "Origen", "Socio", "Canal", "Medio", "Provincia", "Descripción"];
  const lines = rows.map((r) =>
    [fmtDate(r.occurredOn), r.kind === "ingreso" ? "Ingreso" : "Egreso", money(r.amount), r.accountName, r.categoryName ?? "", r.accountingCode ? `${r.accountingCode} ${r.accountingName ?? ""}`.trim() : "", r.origin, r.memberName ?? "", r.channel ?? "", r.paymentMethod ?? "", r.province ?? "", r.description ?? ""].map(esc).join(";"),
  );
  return `﻿${[head.join(";"), ...lines].join("\r\n")}`;
}

const validIso = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** Período de un reporte desde la URL: por defecto del 1.º del mes a hoy; fechas inválidas se ignoran; si vienen al revés se ordenan. */
export function parseRange(q: { from?: string; to?: string }, today: string): { from: string; to: string } {
  const from = validIso(q.from) ? q.from : `${today.slice(0, 7)}-01`;
  const to = validIso(q.to) ? q.to : today;
  return from <= to ? { from, to } : { from: to, to: from };
}
