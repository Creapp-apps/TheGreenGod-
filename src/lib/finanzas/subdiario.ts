import type { LedgerRow } from "./metrics";

// Subdiario de ventas interno: ingresos cobrados del período con su imputación. Es la salida que en la fase fiscal
// pasará a leer facturas en lugar de movimientos, sin cambiar de forma.
export type SubdiarioRow = { id: string; date: string; number: string; concept: string; customer: string; accounting: string; channel: string; total: number };
export type Subdiario = { rows: SubdiarioRow[]; totals: { total: number; porImputacion: Record<string, number> } };

const r2 = (n: number) => Math.round(n * 100) / 100;
const label = (r: Pick<LedgerRow, "accountingCode" | "accountingName">) => (r.accountingCode ? `${r.accountingCode} ${r.accountingName ?? ""}`.trim() : "Sin imputar");
const isAjuste = (r: LedgerRow) => (r.categoryName ?? "").startsWith("Ajuste") || r.accountingCode === "9.02";

export function buildSubdiario(rows: readonly LedgerRow[], range: { from: string; to: string }): Subdiario {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out: SubdiarioRow[] = [];
  const porImputacion: Record<string, number> = {};
  let total = 0;
  const sorted = [...rows].filter((r) => r.occurredOn >= range.from && r.occurredOn <= range.to).sort((a, b) => (a.occurredOn < b.occurredOn ? -1 : a.occurredOn > b.occurredOn ? 1 : 0));
  for (const r of sorted) {
    if (r.origin === "transferencia") continue;
    const isReversal = r.origin === "reversa";
    if (!isReversal && (r.kind !== "ingreso" || isAjuste(r))) continue;
    // La devolución se imputa donde se imputó el cobro original (si está a la vista).
    const orig = isReversal && r.sourceId ? byId.get(r.sourceId) : undefined;
    const acc = label(orig ?? r);
    const signed = isReversal ? -r.amount : r.amount;
    out.push({
      id: r.id,
      date: r.occurredOn,
      number: /\b[PR]-\d{6}\b/.exec(r.description ?? "")?.[0] ?? "—",
      concept: r.description ?? r.categoryName ?? "",
      customer: r.memberName ?? "—",
      accounting: acc,
      channel: r.channel ?? "",
      total: signed,
    });
    porImputacion[acc] = r2((porImputacion[acc] ?? 0) + signed);
    total += signed;
  }
  return { rows: out, totals: { total: r2(total), porImputacion } };
}

const esc = (v: string) => (/[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** CSV para Excel en español (separador «;», coma decimal, UTF-8 con BOM). */
export function subdiarioCsv(s: Subdiario): string {
  const head = ["Fecha", "Comprobante", "Concepto", "Cliente", "Imputación", "Canal", "Total"];
  const lines = s.rows.map((r) => [r.date.split("-").reverse().join("/"), r.number, r.concept, r.customer, r.accounting, r.channel, r.total.toFixed(2).replace(".", ",")].map(esc).join(";"));
  return `﻿${[head.join(";"), ...lines, ["", "", "", "", "TOTAL", "", s.totals.total.toFixed(2).replace(".", ",")].join(";")].join("\r\n")}`;
}
