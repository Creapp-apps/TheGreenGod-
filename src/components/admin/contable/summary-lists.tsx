"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Segmented } from "@/components/admin/ui/segmented";
import { formatMoney } from "@/lib/finanzas/rules";
import { fmtDate, ORIGIN_LABEL } from "./labels";

const EASE = [0.22, 1, 0.36, 1] as const;

/** Desglose con barra proporcional que crece al aparecer. */
export function Breakdown({ title, rows }: { title: string; rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map(([, v]) => Math.abs(v)));
  return (
    <MotionConfig reducedMotion="user">
      <section className="rounded-xl border border-neutral-200 bg-white p-4 transition-[border-color,box-shadow] duration-200 hover:border-neutral-300 hover:shadow-sm">
        <h2 className="mb-2 text-sm font-medium">{title}</h2>
        {rows.length === 0 ? <p className="text-sm text-neutral-400">Sin datos.</p> : (
          <ul className="space-y-1 text-sm">
            {rows.map(([k, v], i) => (
              <li key={k} className="relative flex justify-between gap-3 overflow-hidden rounded-md px-2 py-1 transition-colors hover:bg-neutral-50">
                <motion.span
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 -z-0 rounded-md ${v < 0 ? "bg-red-500/10" : "bg-green-600/10"}`}
                  initial={{ width: 0 }}
                  animate={{ width: `${(Math.abs(v) / max) * 100}%` }}
                  transition={{ duration: 0.7, ease: EASE, delay: 0.15 + i * 0.05 }}
                />
                <span className="relative text-neutral-600">{k}</span>
                <span className="relative font-medium">{formatMoney(v)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </MotionConfig>
  );
}

export type RecentOp = { id: string; occurredOn: string; text: string; memberName: string | null; origin: string; href: string | null; accountName: string; kind: "ingreso" | "egreso"; amount: number };

const PILL = "rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-700 transition-colors";

/** Últimas operaciones con filtro por tipo: la lista se reacomoda con animación. */
export function RecentOperations({ rows }: { rows: RecentOp[] }) {
  const [kind, setKind] = useState("");
  const shown = kind ? rows.filter((r) => r.kind === kind) : rows;
  return (
    <MotionConfig reducedMotion="user">
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">Últimas operaciones</h2>
          {rows.length > 0 && (
            <Segmented value={kind} onChange={setKind} aria-label="Tipo de operación" options={[{ value: "", label: "Todas" }, { value: "ingreso", label: "Ingresos" }, { value: "egreso", label: "Egresos" }]} />
          )}
        </div>
        {shown.length === 0 ? (
          <p className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">{rows.length === 0 ? "No hay movimientos en este período." : "No hay operaciones de este tipo."}</p>
        ) : (
          <ul className="divide-y divide-neutral-200 overflow-hidden rounded-xl border border-neutral-200 bg-white">
            <AnimatePresence initial={false} mode="popLayout">
              {shown.map((r, i) => (
                <motion.li
                  key={r.id}
                  layout="position"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                  transition={{ duration: 0.35, ease: EASE, delay: Math.min(i, 10) * 0.03 }}
                  className="flex flex-wrap items-center gap-3 bg-white p-3 text-sm transition-colors hover:bg-neutral-50"
                >
                  <span className="text-neutral-500">{fmtDate(r.occurredOn)}</span>
                  <span className="min-w-0 flex-1">{r.text}{r.memberName && <span className="ml-2 text-xs text-neutral-500">{r.memberName}</span>}</span>
                  {r.href ? <Link href={r.href} className={`${PILL} hover:bg-neutral-200`}>{ORIGIN_LABEL[r.origin]}</Link> : <span className={PILL}>{ORIGIN_LABEL[r.origin]}</span>}
                  <span className="text-xs text-neutral-500">{r.accountName}</span>
                  <span className={`font-semibold ${r.kind === "egreso" ? "text-red-700" : "text-green-700"}`}>{r.kind === "egreso" ? "−" : "+"}{formatMoney(r.amount)}</span>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </section>
    </MotionConfig>
  );
}
