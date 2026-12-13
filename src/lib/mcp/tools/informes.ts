import "server-only";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { scopeDoctorId } from "@/lib/auth/scope";
import { BOARD_STEPS, isOverdue, type OnboardingStep } from "@/lib/incorporacion/steps";
import { defineTool } from "../registry";

// Informes ya resumidos: números y tramos, nunca listas de personas. Cada sección sale solo si el rol puede verla.
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

export const informeSemana = defineTool({
  name: "informe_semana",
  description:
    "Resumen de la semana (últimos 7 días y próximos 7): turnos por estado, ingresos y egresos de caja, conversaciones con actividad y solicitudes de incorporación abiertas. Solo números; cada persona ve las secciones de lo que su rol puede ver.",
  input: z.object({}),
  permissions: ["turnos.todos", "turnos.propios", "finanzas", "bandeja", "socios.editar"],
  kind: "lectura",
  health: false,
  async handler(ctx) {
    const role = ctx.principal.profile.role;
    const now = Date.now();
    const out: Record<string, unknown> = { desde: iso(now - 7 * DAY).slice(0, 10), hasta: iso(now + 7 * DAY).slice(0, 10) };
    const scope = scopeDoctorId(ctx.principal.profile, "turnos");
    if (scope !== null) {
      let q = ctx.db.from("appointments").select("*").gte("starts_at", iso(now - 7 * DAY)).lte("starts_at", iso(now + 7 * DAY));
      if (scope !== "all") q = q.eq("doctor_id", scope);
      const { data } = await q.limit(5000);
      const past: Record<string, number> = {};
      const next: Record<string, number> = {};
      for (const a of (Array.isArray(data) ? data : []) as { starts_at: string; status: string }[]) {
        const bucket = Date.parse(a.starts_at) <= now ? past : next;
        bucket[a.status] = (bucket[a.status] ?? 0) + 1;
      }
      out.turnos_ultimos_7_dias = past;
      out.turnos_proximos_7_dias = next;
    }
    if (can(role, "finanzas")) {
      const { data } = await ctx.db.from("finance_movements").select("*").gte("occurred_on", iso(now - 7 * DAY).slice(0, 10)).limit(5000);
      let ingresos = 0;
      let egresos = 0;
      for (const m of (Array.isArray(data) ? data : []) as { kind: string; amount: number; transfer_group_id: string | null }[]) {
        if (m.transfer_group_id) continue;
        if (m.kind === "ingreso") ingresos += Number(m.amount);
        else if (m.kind === "egreso") egresos += Number(m.amount);
      }
      out.caja = { ingresos, egresos, saldo: ingresos - egresos };
    }
    if (can(role, "bandeja")) {
      const { data } = await ctx.db.from("conversations").select("*").gte("last_message_at", iso(now - 7 * DAY)).limit(5000);
      const rows = (Array.isArray(data) ? data : []) as { unread: number | null }[];
      out.conversaciones = { con_actividad: rows.length, sin_leer: rows.filter((c) => (c.unread ?? 0) > 0).length };
    }
    if (can(role, "socios.editar")) {
      const { data } = await ctx.db.from("member_onboarding").select("*").limit(2000);
      out.incorporacion_abiertas = ((Array.isArray(data) ? data : []) as { step: OnboardingStep }[]).filter((c) => BOARD_STEPS.includes(c.step)).length;
    }
    return { data: out, rowCount: 1 };
  },
});

export const informeCuotas = defineTool({
  name: "informe_cuotas",
  description: "Cuotas vencidas de socios activos agrupadas por atraso (1–7 días, 8–30, más de 30): cantidad de socios y monto de cada tramo, y el total. No lista personas.",
  input: z.object({}),
  permissions: ["finanzas"],
  kind: "lectura",
  health: false,
  async handler(ctx) {
    const t = new Date().toISOString().slice(0, 10);
    const { data } = await ctx.db.from("members").select("*").eq("status", "activo").limit(5000);
    const tramos = { "1_a_7_dias": { socios: 0, monto: 0 }, "8_a_30_dias": { socios: 0, monto: 0 }, "mas_de_30_dias": { socios: 0, monto: 0 } };
    for (const m of (Array.isArray(data) ? data : []) as { next_due_date: string | null; fee_amount: number | null }[]) {
      if (!m.next_due_date || m.next_due_date >= t) continue;
      const dias = Math.floor((Date.parse(`${t}T00:00:00Z`) - Date.parse(`${m.next_due_date}T00:00:00Z`)) / DAY);
      const k = dias <= 7 ? "1_a_7_dias" : dias <= 30 ? "8_a_30_dias" : "mas_de_30_dias";
      tramos[k].socios++;
      tramos[k].monto += Number(m.fee_amount ?? 0);
    }
    const total = Object.values(tramos).reduce((a, x) => ({ socios: a.socios + x.socios, monto: a.monto + x.monto }), { socios: 0, monto: 0 });
    return { data: { tramos, total }, rowCount: 1 };
  },
});

export const informeIncorporacion = defineTool({
  name: "informe_incorporacion",
  description: "Estado del tablero de incorporación: solicitudes por paso, cuántas tienen el vencimiento pasado y cuántas llevan más de 14 días sin moverse. No lista personas.",
  input: z.object({}),
  permissions: ["socios.editar"],
  kind: "lectura",
  health: false,
  async handler(ctx) {
    const now = new Date();
    const { data } = await ctx.db.from("member_onboarding").select("*").limit(2000);
    const porPaso: Record<string, number> = {};
    let vencidas = 0;
    let estancadas = 0;
    for (const c of (Array.isArray(data) ? data : []) as { step: OnboardingStep; due_at: string | null; step_changed_at: string }[]) {
      porPaso[c.step] = (porPaso[c.step] ?? 0) + 1;
      if (isOverdue(c, now)) vencidas++;
      if (BOARD_STEPS.includes(c.step) && now.getTime() - Date.parse(c.step_changed_at) > 14 * DAY) estancadas++;
    }
    return { data: { por_paso: porPaso, vencidas, mas_de_14_dias_sin_moverse: estancadas }, rowCount: 1 };
  },
});
