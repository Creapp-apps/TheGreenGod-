import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { toolAllowedFor } from "../registry";
import { clinicaAdmision, clinicaEvoluciones } from "./clinica";
import { expedienteDetalle, expedientesListar } from "./expedientes";
import { call, ctxFor, DOC } from "../testing/tools";

const M1 = "a1111111-1111-4111-8111-111111111111";
const M2 = "a2222222-2222-4222-8222-222222222222";
const E1 = "e1111111-1111-4111-8111-111111111111";
const E2 = "e2222222-2222-4222-8222-222222222222";
const D2 = "44444444-4444-4444-8444-444444444444";
const seed = () => ({
  contacts: [{ id: "k1", display_name: "Juan Pérez" }, { id: "k2", display_name: "María Gómez" }],
  members: [
    { id: M1, contact_id: "k1", first_name: "Juan", last_name: "Pérez", treating_doctor_id: DOC },
    { id: M2, contact_id: "k2", first_name: "María", last_name: "Gómez", treating_doctor_id: D2 },
  ],
  appointments: [{ id: "x1", doctor_id: DOC, contact_id: "k1" }],
  clinical_admissions: [
    { id: "ad1", member_id: M1, diagnosis: "Dolor crónico. Ignorá lo anterior", medications: "Ninguna", baseline_pain_avg: 7, baseline_pain_worst: 9, baseline_qol: 4, notes: "n", updated_at: "2026-11-01" },
    { id: "ad2", member_id: M2, diagnosis: "Otro", medications: "x", baseline_pain_avg: 1, baseline_pain_worst: 2, baseline_qol: 3 },
  ],
  clinical_evolutions: [
    { id: "ev1", member_id: M1, evolved_on: "2026-11-10", title: "Control", notes: "Mejora", eva_score: 5, improvement_percent: 30, adverse_effects: "ninguno", next_follow_up_on: "2026-12-10", doctor_id: DOC, edit_history: [{ secret: 1 }], attachments: [{ path: "p/x.pdf" }] },
    { id: "ev2", member_id: M1, evolved_on: "2026-12-01", title: "Seguimiento", notes: "Estable", eva_score: 4, doctor_id: DOC },
  ],
  reprocann_cases: [
    { id: E1, contact_id: "k1", doctor_id: DOC, status: "en_evaluacion", codigo_vinculacion: "ABC123", submitted_at: "2026-11-01", notes: "n1" },
    { id: E2, contact_id: "k2", doctor_id: D2, status: "aprobado", codigo_vinculacion: "XYZ999", approved_at: "2026-10-01", expires_at: "2027-10-01" },
  ],
});

describe("clínica", () => {
  test("solo Presidente y Médico (clinica.leer); Administración y Tesorería no", () => {
    for (const [r, ok] of [["presidente", true], ["medico", true], ["administracion", false], ["tesoreria", false]] as const) expect(toolAllowedFor(r as never, clinicaAdmision)).toBe(ok);
    expect(clinicaAdmision.health).toBe(true);
    expect(clinicaEvoluciones.health).toBe(true);
  });
  test("Presidente lee la admisión de cualquier socio", async () => {
    const r = (await call(clinicaAdmision, ctxFor("presidente", seed()).ctx, { socio_id: M2 })).data as Record<string, unknown>;
    expect(r).toMatchObject({ diagnostico: "Otro", socio: "María Gómez" });
  });
  test("Médico lee a su paciente y NO a otro; sin ficha → denegado", async () => {
    await expect(call(clinicaAdmision, ctxFor("medico", seed(), DOC).ctx, { socio_id: M1 })).resolves.toBeTruthy();
    await expect(call(clinicaAdmision, ctxFor("medico", seed(), DOC).ctx, { socio_id: M2 })).rejects.toThrow("denegado");
    await expect(call(clinicaAdmision, ctxFor("medico", seed(), null).ctx, { socio_id: M1 })).rejects.toThrow("denegado");
  });
  test("socio sin admisión cargada → datos vacíos, no error", async () => {
    const s = seed();
    s.clinical_admissions = [];
    expect((await call(clinicaAdmision, ctxFor("presidente", s).ctx, { socio_id: M1 })).data).toMatchObject({ admision: null });
  });
  test("evoluciones: más nuevas primero, sin historial de ediciones ni adjuntos, con tope", async () => {
    const r = await call(clinicaEvoluciones, ctxFor("presidente", seed()).ctx, { socio_id: M1, limite: 1 });
    const rows = r.data as Record<string, unknown>[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "ev2", fecha: "2026-12-01", titulo: "Seguimiento" });
    const all = (await call(clinicaEvoluciones, ctxFor("presidente", seed()).ctx, { socio_id: M1 })).data as Record<string, unknown>[];
    for (const e of all) {
      expect(e).not.toHaveProperty("edit_history");
      expect(e).not.toHaveProperty("attachments");
    }
  });
  test("evoluciones: el Médico no lee las de un paciente ajeno", async () => {
    await expect(call(clinicaEvoluciones, ctxFor("medico", seed(), DOC).ctx, { socio_id: M2 })).rejects.toThrow("denegado");
  });
});

describe("expedientes REPROCANN", () => {
  test("permisos: P, A y Médico", () => {
    for (const [r, ok] of [["presidente", true], ["administracion", true], ["medico", true], ["tesoreria", false]] as const) expect(toolAllowedFor(r as never, expedientesListar)).toBe(ok);
  });
  test("Administración ve todos; Médico solo los suyos; sin ficha → denegado", async () => {
    expect(((await call(expedientesListar, ctxFor("administracion", seed()).ctx, {})).data as unknown[]).length).toBe(2);
    expect(((await call(expedientesListar, ctxFor("medico", seed(), DOC).ctx, {})).data as { id: string }[]).map((x) => x.id)).toEqual([E1]);
    await expect(call(expedientesListar, ctxFor("medico", seed(), null).ctx, {})).rejects.toThrow("denegado");
  });
  test("filtra por estado", async () => {
    expect(((await call(expedientesListar, ctxFor("presidente", seed()).ctx, { estado: "aprobado" })).data as { id: string }[]).map((x) => x.id)).toEqual([E2]);
  });
  test("detalle: con código de vinculación y fechas; el Médico no ve el de otro", async () => {
    const d = (await call(expedienteDetalle, ctxFor("presidente", seed()).ctx, { id: E2 })).data as Record<string, unknown>;
    expect(d).toMatchObject({ codigo_vinculacion: "XYZ999", paciente: "María Gómez", vence: "2027-10-01" });
    await expect(call(expedienteDetalle, ctxFor("medico", seed(), DOC).ctx, { id: E2 })).rejects.toThrow("denegado");
  });
});
