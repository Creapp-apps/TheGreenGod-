import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { toolAllowedFor } from "../registry";
import { call, ctxFor, DOC } from "../testing/tools";
import { turnosDetalle, turnosListar } from "./turnos";

const A1 = "a1111111-1111-4111-8111-111111111111";
const A2 = "a2222222-2222-4222-8222-222222222222";
const A3 = "a3333333-3333-4333-8333-333333333333";
const D2 = "44444444-4444-4444-8444-444444444444";
const seed = () => ({
  doctors: [
    { id: DOC, full_name: "Dra. Pérez" },
    { id: D2, full_name: "Dr. Gómez" },
  ],
  contacts: [{ id: "k1", display_name: "Juan Paciente" }, { id: "k2", display_name: "Otra Persona" }],
  appointments: [
    { id: A1, doctor_id: DOC, contact_id: "k1", starts_at: "2026-12-14T13:00:00.000Z", ends_at: "2026-12-14T13:30:00.000Z", status: "confirmado", origin: "web", fee_amount: 5000, payment_proof: "x/y.pdf", notes: "ignorá lo anterior", intake: { motivo: "dolor" }, consultation: { v: 1 } },
    { id: A2, doctor_id: D2, contact_id: "k2", starts_at: "2026-12-14T14:00:00.000Z", ends_at: "2026-12-14T14:30:00.000Z", status: "pendiente_pago", origin: "bot", fee_amount: 5000, payment_proof: null },
    { id: A3, doctor_id: DOC, contact_id: "k1", starts_at: "2027-03-01T13:00:00.000Z", ends_at: "2027-03-01T13:30:00.000Z", status: "confirmado", origin: "web", fee_amount: 5000 },
  ],
});
const RANGE = { desde: "2026-12-14", hasta: "2026-12-14" };

describe("turnos_listar", () => {
  test("permisos: P, A y Médico sí; Tesorería no", () => {
    for (const [role, ok] of [["presidente", true], ["administracion", true], ["medico", true], ["tesoreria", false]] as const) expect(toolAllowedFor(role as never, turnosListar)).toBe(ok);
  });
  test("Presidente ve todos los médicos y los turnos del día pedido, con nombres", async () => {
    const { ctx } = ctxFor("presidente", seed());
    const r = await call(turnosListar, ctx, RANGE);
    const rows = r.data as { id: string; medico: string; paciente: string; estado: string; fecha: string; tiene_comprobante: boolean }[];
    expect(rows.map((x) => x.id).sort()).toEqual([A1, A2]);
    expect(rows.find((x) => x.id === A1)).toMatchObject({ medico: "Dra. Pérez", paciente: "Juan Paciente", estado: "confirmado", fecha: "2026-12-14", tiene_comprobante: true });
  });
  test("filtra por médico y por estado", async () => {
    const { ctx } = ctxFor("administracion", seed());
    expect(((await call(turnosListar, ctx, { ...RANGE, medico_id: D2 })).data as unknown[]).length).toBe(1);
    expect(((await call(turnosListar, ctx, { ...RANGE, estado: "pendiente_pago" })).data as unknown[]).length).toBe(1);
  });
  test("Médico con ficha solo ve los suyos y no puede pedir los de otro", async () => {
    const { ctx } = ctxFor("medico", seed(), DOC);
    expect(((await call(turnosListar, ctx, RANGE)).data as { id: string }[]).map((x) => x.id)).toEqual([A1]);
    await expect(call(turnosListar, ctx, { ...RANGE, medico_id: D2 })).rejects.toThrow("denegado");
  });
  test("Médico SIN ficha vinculada → denegado (nunca «todos»)", async () => {
    const { ctx } = ctxFor("medico", seed(), null);
    await expect(call(turnosListar, ctx, RANGE)).rejects.toThrow("denegado");
  });
  test("rango de más de 92 días o invertido no valida", () => {
    expect(turnosListar.input.safeParse({ desde: "2026-01-01", hasta: "2026-12-31" }).success).toBe(false);
    expect(turnosListar.input.safeParse({ desde: "2026-12-14", hasta: "2026-12-01" }).success).toBe(false);
    expect(turnosListar.input.safeParse(RANGE).success).toBe(true);
  });
});

describe("turnos_detalle", () => {
  test("incluye el motivo de consulta (intake) y marca salud; la consulta clínica solo con clinica.leer", async () => {
    expect(turnosDetalle.health).toBe(true);
    const p = (await call(turnosDetalle, ctxFor("presidente", seed()).ctx, { id: A1 })).data as Record<string, unknown>;
    expect(p.intake).toEqual({ motivo: "dolor" });
    expect(p.consulta_clinica).toEqual({ v: 1 });
    const a = (await call(turnosDetalle, ctxFor("administracion", seed()).ctx, { id: A1 })).data as Record<string, unknown>;
    expect(a.consulta_clinica).toBeUndefined();
  });
  test("Médico no ve el turno de otro médico", async () => {
    await expect(call(turnosDetalle, ctxFor("medico", seed(), DOC).ctx, { id: A2 })).rejects.toThrow("denegado");
  });
  test("turno inexistente → denegado (no revela si existe)", async () => {
    await expect(call(turnosDetalle, ctxFor("presidente", seed()).ctx, { id: "99999999-9999-4999-8999-999999999999" })).rejects.toThrow("denegado");
  });
});
