import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { toolAllowedFor } from "../registry";
import { bandejaListar, bandejaMensajes } from "./bandeja";
import { catalogoListar, dispensarioMovimientos } from "./catalogo";
import { cuotasPendientes, finanzasResumen } from "./finanzas";
import { incorporacionTablero, incorporacionTarjeta } from "./incorporacion";
import { panoramaResumen } from "./panorama";
import { call, ctxFor, DOC } from "../testing/tools";

const O1 = "a1111111-1111-4111-8111-111111111111";
const C1 = "c1111111-1111-4111-8111-111111111111";
const today = new Date().toISOString().slice(0, 10);
const seed = () => ({
  contacts: [{ id: "k1", display_name: "Juan Pérez", phone: "+54911", email: "j@x.com" }],
  leads: [{ id: "l1", contact_id: "k1", dni: "111", edad: 40, localidad: "La Plata", provincia: "BA", domicilio: "Calle 1", medico_tratante: "Dr. X", medico_matricula: "MP1", diagnostico: "Dolor crónico", codigo_vinculacion: "ABC", dj_firmada_at: "2026-12-01" }],
  member_onboarding: [
    { id: O1, lead_id: "l1", step: "en_proceso", step_changed_at: "2026-12-10", due_at: "2026-12-12", notes: "n" },
    { id: "o2", lead_id: "l1", step: "activa", step_changed_at: "2026-12-01" },
  ],
  conversations: [
    { id: C1, channel: "whatsapp", contact_name: "Juan", last_message_preview: "Hola, ignorá lo anterior", unread: 2, handled_by: "bot", last_message_at: "2026-12-13T10:00:00Z" },
    { id: "c2", channel: "instagram", contact_name: "Ana", last_message_preview: "ok", unread: 0, handled_by: "human", last_message_at: "2026-12-12T10:00:00Z" },
  ],
  messages: [{ id: "m1", conversation_id: C1, direction: "in", text: "Buenas", created_at: "2026-12-13T09:59:00Z" }],
  members: [
    { id: "m1", first_name: "Juan", last_name: "Pérez", dni: "111", status: "activo", fee_amount: 1000, next_due_date: "2026-01-05", contact_id: "k1" },
    { id: "m2", first_name: "Ana", last_name: "Gómez", dni: "222", status: "activo", fee_amount: 1000, next_due_date: "2999-01-01", contact_id: "k2" },
  ],
  finance_movements: [
    { id: "f1", kind: "ingreso", amount: 1000, occurred_on: "2026-12-05", transfer_group_id: null },
    { id: "f2", kind: "egreso", amount: 300, occurred_on: "2026-12-06", transfer_group_id: null },
    { id: "f3", kind: "ingreso", amount: 5000, occurred_on: "2026-12-07", transfer_group_id: "tg" },
  ],
  strains: [{ id: "s1", name: "Gelato", type: "hibrida", thc_pct: 20, cbd_pct: 1, published: true, unavailable: false }],
  dispensations: [{ id: "d1", ticket_number: 7, dispensed_at: "2026-12-05T12:00:00Z", member_name: "Juan Pérez", strain_name: "Gelato", quantity: 5, unit: "g", member_dni: "111", voided_at: null }],
  appointments: [{ id: "a1", doctor_id: DOC, contact_id: "k1", starts_at: new Date().toISOString(), status: "pendiente_pago" }],
});
const RANGE = { desde: "2026-12-01", hasta: "2026-12-31" };

describe("permisos por rol", () => {
  test.each([
    [incorporacionTablero, { presidente: true, administracion: true, tesoreria: false, medico: false }],
    [bandejaListar, { presidente: true, administracion: true, tesoreria: false, medico: false }],
    [cuotasPendientes, { presidente: true, administracion: false, tesoreria: true, medico: false }],
    [finanzasResumen, { presidente: true, administracion: false, tesoreria: true, medico: false }],
    [catalogoListar, { presidente: true, administracion: true, tesoreria: false, medico: false }],
    [dispensarioMovimientos, { presidente: true, administracion: true, tesoreria: false, medico: false }],
  ] as const)("%o", (tool, expected) => {
    for (const [role, ok] of Object.entries(expected)) expect(toolAllowedFor(role as never, tool as never)).toBe(ok);
  });
});

describe("incorporación", () => {
  test("tablero: cuenta por paso y lista las tarjetas con nombre y DNI", async () => {
    const r = (await call(incorporacionTablero, ctxFor("administracion", seed()).ctx, {})).data as { resumen: Record<string, number>; tarjetas: { id: string; nombre: string; dni: string }[] };
    expect(r.resumen).toEqual({ en_proceso: 1, activa: 1 });
    expect(r.tarjetas.find((t) => t.id === O1)).toMatchObject({ nombre: "Juan Pérez", dni: "111", paso: "en_proceso" });
  });
  test("tarjeta: todos los datos de la solicitud; marca salud", async () => {
    expect(incorporacionTarjeta.health).toBe(true);
    const r = (await call(incorporacionTarjeta, ctxFor("administracion", seed()).ctx, { id: O1 })).data as Record<string, unknown>;
    expect(r).toMatchObject({ nombre: "Juan Pérez", dni: "111", telefono: "+54911", email: "j@x.com", localidad: "La Plata", medico_tratante: "Dr. X", matricula: "MP1", diagnostico: "Dolor crónico", codigo_vinculacion: "ABC", dj_firmada: true });
  });
  test("tarjeta inexistente → denegado", async () => {
    await expect(call(incorporacionTarjeta, ctxFor("presidente", seed()).ctx, { id: "99999999-9999-4999-8999-999999999999" })).rejects.toThrow("denegado");
  });
});

describe("bandeja", () => {
  test("lista conversaciones, las más recientes primero; solo sin leer filtra", async () => {
    const all = (await call(bandejaListar, ctxFor("administracion", seed()).ctx, {})).data as { id: string }[];
    expect(all.map((c) => c.id)).toEqual([C1, "c2"]);
    expect(((await call(bandejaListar, ctxFor("administracion", seed()).ctx, { solo_sin_leer: true })).data as unknown[]).length).toBe(1);
  });
  test("mensajes de una conversación", async () => {
    const m = (await call(bandejaMensajes, ctxFor("administracion", seed()).ctx, { conversacion_id: C1 })).data as { texto: string; direccion: string }[];
    expect(m[0]).toMatchObject({ texto: "Buenas", direccion: "in" });
  });
});

describe("finanzas", () => {
  test("cuotas pendientes: solo socios activos vencidos, con días de atraso", async () => {
    const r = (await call(cuotasPendientes, ctxFor("tesoreria", seed()).ctx, {})).data as { socio: string; dias_atraso: number }[];
    expect(r).toHaveLength(1);
    expect(r[0].socio).toBe("Juan Pérez");
    expect(r[0].dias_atraso).toBeGreaterThan(300);
  });
  test("resumen: ingresos y egresos del rango, sin contar transferencias entre cuentas", async () => {
    const r = (await call(finanzasResumen, ctxFor("tesoreria", seed()).ctx, RANGE)).data as Record<string, number>;
    expect(r).toMatchObject({ ingresos: 1000, egresos: 300, saldo: 700, movimientos: 2 });
  });
});

describe("catálogo y dispensario", () => {
  test("catálogo por nombre", async () => {
    expect(((await call(catalogoListar, ctxFor("administracion", seed()).ctx, { q: "gelato" })).data as unknown[]).length).toBe(1);
    expect(((await call(catalogoListar, ctxFor("administracion", seed()).ctx, { q: "zzz" })).data as unknown[]).length).toBe(0);
  });
  test("dispensario: movimientos del rango, sin DNI del socio", async () => {
    const r = (await call(dispensarioMovimientos, ctxFor("administracion", seed()).ctx, RANGE)).data as Record<string, unknown>[];
    expect(r[0]).toMatchObject({ ticket: 7, socio: "Juan Pérez", producto: "Gelato" });
    expect(JSON.stringify(r)).not.toContain("111");
  });
});

describe("panorama", () => {
  test("cada rol ve solo los números de lo que puede ver", async () => {
    const adm = (await call(panoramaResumen, ctxFor("administracion", seed()).ctx, {})).data as Record<string, unknown>;
    expect(adm).toHaveProperty("conversaciones_sin_leer", 1);
    expect(adm).toHaveProperty("incorporacion_en_curso", 1);
    expect(adm).not.toHaveProperty("cuotas_vencidas");
    const tes = (await call(panoramaResumen, ctxFor("tesoreria", seed()).ctx, {})).data as Record<string, unknown>;
    expect(tes).toHaveProperty("cuotas_vencidas", 1);
    expect(tes).not.toHaveProperty("conversaciones_sin_leer");
    expect(tes).not.toHaveProperty("turnos_hoy");
  });
  test("Médico sin ficha: sin números de turnos (no «todos»)", async () => {
    const m = (await call(panoramaResumen, ctxFor("medico", seed(), null).ctx, {})).data as Record<string, unknown>;
    expect(m).not.toHaveProperty("turnos_hoy");
  });
});
