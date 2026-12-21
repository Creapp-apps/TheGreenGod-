"use client";

import { useMemo, useState } from "react";
import { MotionConfig, motion } from "motion/react";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import type { Subdiario, SubdiarioRow } from "@/lib/finanzas/subdiario";
import { formatMoney } from "@/lib/finanzas/rules";
import { fmtDate } from "./labels";

type Key = "date" | "number" | "concept" | "customer" | "accounting" | "total";
const COLS: { key: Key; label: string; right?: boolean }[] = [
  { key: "date", label: "Fecha" }, { key: "number", label: "Comprobante" }, { key: "concept", label: "Concepto" },
  { key: "customer", label: "Cliente" }, { key: "accounting", label: "Imputación" }, { key: "total", label: "Total", right: true },
];

/** Tabla del subdiario: se ordena por cualquier columna y las filas se reacomodan con animación. */
export function SubdiarioTable({ data }: { data: Subdiario }) {
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 } | null>(null);
  const rows = useMemo(() => {
    if (!sort) return data.rows;
    const { key, dir } = sort;
    return [...data.rows].sort((a: SubdiarioRow, b: SubdiarioRow) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * dir);
  }, [data.rows, sort]);

  const toggle = (key: Key) => setSort((s) => (s?.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null));

  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
            <tr>
              {COLS.map((c) => {
                const active = sort?.key === c.key;
                const Icon = !active ? ChevronsUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
                return (
                  <th key={c.key} className={`p-0 ${c.right ? "text-right" : ""}`} aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                    <button type="button" onClick={() => toggle(c.key)} className={`group inline-flex w-full items-center gap-1 p-2 transition-colors hover:text-neutral-900 ${c.right ? "justify-end" : ""} ${active ? "text-neutral-900" : ""}`}>
                      {c.label}
                      <Icon className={`size-3 transition-opacity ${active ? "opacity-100" : "opacity-0 group-hover:opacity-60"}`} aria-hidden />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <motion.tr key={r.id} layout="position" transition={{ type: "tween", duration: 0.32, ease: [0.22, 1, 0.36, 1] }} className="border-t border-neutral-100 transition-colors hover:bg-neutral-50">
                <td className="p-2 text-neutral-500">{fmtDate(r.date)}</td>
                <td className="p-2 font-mono text-xs">{r.number}</td>
                <td className="p-2">{r.concept}</td>
                <td className="p-2">{r.customer}</td>
                <td className="p-2 text-neutral-600">{r.accounting}</td>
                <td className={`p-2 text-right font-medium ${r.total < 0 ? "text-red-700" : ""}`}>{formatMoney(r.total)}</td>
              </motion.tr>
            ))}
          </tbody>
          <tfoot className="border-t border-neutral-300 bg-neutral-50 font-semibold">
            {Object.entries(data.totals.porImputacion).map(([k, v]) => <tr key={k}><td colSpan={5} className="p-2 text-right text-xs font-normal text-neutral-600">{k}</td><td className="p-2 text-right text-xs font-normal">{formatMoney(v)}</td></tr>)}
            <tr><td colSpan={5} className="p-2 text-right">Total</td><td className="p-2 text-right">{formatMoney(data.totals.total)}</td></tr>
          </tfoot>
        </table>
      </div>
    </MotionConfig>
  );
}
