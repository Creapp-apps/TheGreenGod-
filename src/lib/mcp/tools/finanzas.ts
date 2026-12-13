import "server-only";
import { z } from "zod";
import { defineTool } from "../registry";
import { fullName, rangeCheck, rangeShape, RANGE_MESSAGE } from "./common";

const DAY = 86_400_000;
const todayUtc = () => new Date().toISOString().slice(0, 10);

export const cuotasPendientes = defineTool({
  name: "cuotas_pendientes",
  description: "Socios activos con la cuota vencida: nombre, DNI, monto, fecha de vencimiento y días de atraso. Los más atrasados primero.",
  input: z.object({ limite: z.number().int().min(1).max(50).optional() }),
  permissions: ["finanzas"],
  kind: "lectura",
  health: false,
  async handler(ctx, i) {
    const t = todayUtc();
    const { data } = await ctx.db.from("members").select("*").eq("status", "activo").limit(2000);
    const rows = ((Array.isArray(data) ? data : []) as { first_name: string | null; last_name: string | null; dni: string | null; fee_amount: number | null; next_due_date: string | null }[])
      .filter((m) => m.next_due_date && m.next_due_date < t)
      .map((m) => ({ socio: fullName(m), dni: m.dni, cuota: m.fee_amount, vencimiento: m.next_due_date, dias_atraso: Math.floor((Date.parse(`${t}T00:00:00Z`) - Date.parse(`${m.next_due_date}T00:00:00Z`)) / DAY) }))
      .sort((a, b) => b.dias_atraso - a.dias_atraso)
      .slice(0, i.limite ?? 50);
    return { data: rows, rowCount: rows.length };
  },
});

export const finanzasResumen = defineTool({
  name: "finanzas_resumen",
  description: "Resumen de caja de un rango de fechas (hasta 92 días): total de ingresos, egresos, saldo y cantidad de movimientos. No cuenta las transferencias entre cuentas.",
  input: z.object({ ...rangeShape }).refine(rangeCheck, RANGE_MESSAGE),
  permissions: ["finanzas"],
  kind: "lectura",
  health: false,
  async handler(ctx, i) {
    const { data } = await ctx.db.from("finance_movements").select("*").gte("occurred_on", i.desde).lte("occurred_on", i.hasta).limit(5000);
    let ingresos = 0;
    let egresos = 0;
    let n = 0;
    for (const m of (Array.isArray(data) ? data : []) as { kind: string; amount: number; transfer_group_id: string | null }[]) {
      if (m.transfer_group_id) continue;
      n++;
      if (m.kind === "ingreso") ingresos += Number(m.amount);
      else if (m.kind === "egreso") egresos += Number(m.amount);
    }
    return { data: { desde: i.desde, hasta: i.hasta, ingresos, egresos, saldo: ingresos - egresos, movimientos: n }, rowCount: 1 };
  },
});
