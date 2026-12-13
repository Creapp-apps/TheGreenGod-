import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { toolAllowedFor } from "../registry";
import { call, ctxFor, DOC } from "../testing/tools";
import { informeCuotas, informeIncorporacion, informeSemana } from "./informes";

const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const seed = () => ({
  appointments: [
    { id: "a1", doctor_id: DOC, starts_at: day(-2), status: "atendido" },
    { id: "a2", doctor_id: "otro", starts_at: day(-1), status: "cancelado" },
    { id: "a3", doctor_id: DOC, starts_at: day(2), status: "confirmado" },
  ],
  finance_movements: [
    { id: "f1", kind: "ingreso", amount: 1000, occurred_on: day(-1).slice(0, 10), transfer_group_id: null },
    { id: "f2", kind: "egreso", amount: 400, occurred_on: day(-1).slice(0, 10), transfer_group_id: null },
    { id: "f3", kind: "ingreso", amount: 9999, occurred_on: day(-1).slice(0, 10), transfer_group_id: "t" },
  ],
  conversations: [{ id: "c1", unread: 2, last_message_at: day(-1) }, { id: "c2", unread: 0, last_message_at: day(-3) }],
  member_onboarding: [
    { id: "o1", lead_id: "l", step: "en_proceso", step_changed_at: day(-20), due_at: day(-1) },
    { id: "o2", lead_id: "l", step: "en_revision_medica", step_changed_at: day(-1), due_at: null },
    { id: "o3", lead_id: "l", step: "activa", step_changed_at: day(-40), due_at: null },
  ],
  members: [
    { id: "m1", status: "activo", fee_amount: 1000, next_due_date: day(-3).slice(0, 10) },
    { id: "m2", status: "activo", fee_amount: 2000, next_due_date: day(-20).slice(0, 10) },
    { id: "m3", status: "activo", fee_amount: 500, next_due_date: day(-60).slice(0, 10) },
    { id: "m4", status: "activo", fee_amount: 700, next_due_date: day(30).slice(0, 10) },
    { id: "m5", status: "inactivo", fee_amount: 900, next_due_date: day(-60).slice(0, 10) },
  ],
});

describe("informes", () => {
  test("informe_cuotas: tramos y total, sin listar personas; solo finanzas (P, T)", async () => {
    const r = (await call(informeCuotas, ctxFor("tesoreria", seed()).ctx, {})).data as { tramos: Record<string, { socios: number; monto: number }>; total: { socios: number; monto: number } };
    expect(r.tramos["1_a_7_dias"]).toEqual({ socios: 1, monto: 1000 });
    expect(r.tramos["8_a_30_dias"]).toEqual({ socios: 1, monto: 2000 });
    expect(r.tramos.mas_de_30_dias).toEqual({ socios: 1, monto: 500 });
    expect(r.total).toEqual({ socios: 3, monto: 3500 });
    expect(toolAllowedFor("administracion" as never, informeCuotas)).toBe(false);
  });
  test("informe_incorporacion: por paso, vencidas y estancadas", async () => {
    const r = (await call(informeIncorporacion, ctxFor("administracion", seed()).ctx, {})).data as Record<string, unknown>;
    expect(r).toEqual({ por_paso: { en_proceso: 1, en_revision_medica: 1, activa: 1 }, vencidas: 1, mas_de_14_dias_sin_moverse: 1 });
  });
  test("informe_semana: cada rol ve solo sus secciones", async () => {
    const adm = (await call(informeSemana, ctxFor("administracion", seed()).ctx, {})).data as Record<string, unknown>;
    expect(adm).toHaveProperty("turnos_ultimos_7_dias");
    expect(adm).toHaveProperty("conversaciones", { con_actividad: 2, sin_leer: 1 });
    expect(adm).toHaveProperty("incorporacion_abiertas", 2);
    expect(adm).not.toHaveProperty("caja");
    const tes = (await call(informeSemana, ctxFor("tesoreria", seed()).ctx, {})).data as Record<string, unknown>;
    expect(tes).toHaveProperty("caja", { ingresos: 1000, egresos: 400, saldo: 600 });
    expect(tes).not.toHaveProperty("conversaciones");
    expect(tes).not.toHaveProperty("turnos_ultimos_7_dias");
  });
  test("informe_semana del médico: solo sus turnos", async () => {
    const r = (await call(informeSemana, ctxFor("medico", seed(), DOC).ctx, {})).data as { turnos_ultimos_7_dias: Record<string, number>; turnos_proximos_7_dias: Record<string, number> };
    expect(r.turnos_ultimos_7_dias).toEqual({ atendido: 1 });
    expect(r.turnos_proximos_7_dias).toEqual({ confirmado: 1 });
    const sin = (await call(informeSemana, ctxFor("medico", seed(), null).ctx, {})).data as Record<string, unknown>;
    expect(sin).not.toHaveProperty("turnos_ultimos_7_dias");
  });
});
