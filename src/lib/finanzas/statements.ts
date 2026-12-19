import { createHash } from "node:crypto";

// Lectura de extractos CSV de banco (BBVA) y MercadoPago. Los encabezados se reconocen por nombre (no por posición) para
// tolerar cambios de formato; los formatos exactos se afinan con extractos reales. Lógica pura.
export type StatementKind = "bbva" | "mercadopago";
export type StatementLine = { occurredOn: string; description: string; amount: number; reference: string | null; lineHash: string };
export type StatementParse = { lines: StatementLine[]; errors: { row: number; reason: string }[] };

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const SYN = {
  date: ["fecha", "fecha de operacion", "fecha de liberacion", "fecha de acreditacion", "date", "date_created", "release_date", "fecha de pago"],
  desc: ["descripcion", "concepto", "detalle", "tipo de operacion", "description", "reason", "movimiento"],
  amount: ["importe", "monto", "monto neto", "monto neto de la operacion", "net_amount", "amount", "monto de la operacion"],
  debit: ["debito", "debitos", "debe"],
  credit: ["credito", "creditos", "haber"],
  ref: ["referencia", "id de operacion", "numero de operacion", "nro de operacion", "nro. de operacion", "reference", "source_id", "id", "comprobante"],
} as const;

/** Parte el texto en registros respetando comillas: un salto de línea dentro de un campo entre comillas no corta el registro. */
function splitRecords(csv: string): { text: string; n: number }[] {
  const out: { text: string; n: number }[] = [];
  let cur = "";
  let q = false;
  let n = 1;
  let start = 1;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (c === '"') q = !q;
    if (c === "\n" && !q) {
      out.push({ text: cur.replace(/\r$/, ""), n: start });
      cur = "";
      start = n + 1;
    } else cur += c;
    if (c === "\n") n++;
  }
  out.push({ text: cur.replace(/\r$/, ""), n: start });
  return out;
}

/** Parte una línea de CSV respetando comillas; el separador (`;` o `,`) se detecta en el encabezado. */
function splitLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q;
    } else if (c === sep && !q) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

/** dd/mm/aaaa, dd-mm-aaaa o aaaa-mm-dd (con hora opcional) → aaaa-mm-dd; null si no es una fecha real. */
function parseDate(raw: string): string | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  let mt = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (mt) [y, m, d] = [+mt[1], +mt[2], +mt[3]];
  else if ((mt = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(s))) [d, m, y] = [+mt[1], +mt[2], +mt[3]];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** «1.234,56», «-1234.56», «$ 1.234,56», «(500,00)» → número con signo; null si vacío o ilegible. */
function parseSigned(raw: string | undefined): number | null {
  if (!raw) return null;
  let s = raw.replace(/[^\d.,()-]/g, "");
  if (!s) return null;
  const neg = s.startsWith("-") || s.endsWith("-") || (s.startsWith("(") && s.endsWith(")"));
  s = s.replace(/[()-]/g, "");
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", ".");
  else if (lastDot > lastComma && lastComma !== -1) s = s.replace(/,/g, "");
  else if (lastComma === -1 && lastDot !== -1 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

const idx = (header: string[], names: readonly string[]) => header.findIndex((h) => names.includes(h));

export function parseStatement(_kind: StatementKind, csv: string): StatementParse {
  const rows = splitRecords(csv.replace(/^﻿/, "")).filter((r) => r.text.trim() !== "");
  if (rows.length === 0) return { lines: [], errors: [] };
  const sep = (rows[0].text.match(/;/g)?.length ?? 0) >= (rows[0].text.match(/,/g)?.length ?? 0) && rows[0].text.includes(";") ? ";" : ",";
  const header = splitLine(rows[0].text, sep).map(norm);
  const cDate = idx(header, SYN.date);
  const cDesc = idx(header, SYN.desc);
  const cAmount = idx(header, SYN.amount);
  const cDebit = idx(header, SYN.debit);
  const cCredit = idx(header, SYN.credit);
  const cRef = idx(header, SYN.ref);
  if (cDate < 0 || (cAmount < 0 && cDebit < 0 && cCredit < 0)) {
    return { lines: [], errors: [{ row: 1, reason: "No reconocimos las columnas: hacen falta una fecha y un importe (o débito y crédito)." }] };
  }

  const lines: StatementLine[] = [];
  const errors: StatementParse["errors"] = [];
  const seen = new Map<string, number>();
  for (const r of rows.slice(1)) {
    const cells = splitLine(r.text, sep);
    const date = parseDate(cells[cDate] ?? "");
    let amount: number | null;
    if (cAmount >= 0) amount = parseSigned(cells[cAmount]);
    else {
      const debit = parseSigned(cells[cDebit]);
      const credit = parseSigned(cells[cCredit]);
      amount = credit !== null && credit !== 0 ? Math.abs(credit) : debit !== null && debit !== 0 ? -Math.abs(debit) : null;
    }
    if (!date) { errors.push({ row: r.n, reason: "Fecha ilegible." }); continue; }
    if (amount === null || amount === 0) { errors.push({ row: r.n, reason: "Importe vacío o ilegible." }); continue; }
    const description = (cDesc >= 0 ? cells[cDesc] : "")?.slice(0, 300) ?? "";
    const reference = (cRef >= 0 ? cells[cRef] : "") || null;
    const key = `${date}|${amount.toFixed(2)}|${description}|${reference ?? ""}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    lines.push({ occurredOn: date, description, amount, reference, lineHash: createHash("sha256").update(`${key}|${n}`).digest("hex") });
  }
  return { lines, errors };
}
