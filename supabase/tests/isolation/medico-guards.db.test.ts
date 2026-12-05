import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { asUser, cleanupTenants, seedTenants, TENANTS, type Seeded, type TenantKey } from "./fixtures";

// Triggers guard_medico_appointment_update y guard_medico_case_update por ONG (spec §12.4), con médicos
// reales de GoTrue. Cada médico queda vinculado al médico sembrado de su ONG (profiles.doctor_id), así que
// el turno y el expediente sembrados de su ONG son "suyos".
//  - Dentro de su ONG: el médico cambia el estado del turno pero ningún otro campo; edita notas del expediente
//    pero no lo reasigna ni le cambia el estado directo (eso va por advance_case).
//  - Contra la otra ONG: no ve, no modifica y no transiciona nada.

const T = 240_000;
let db: Client;
let seeded: Seeded;
const tid = (k: TenantKey) => TENANTS[k].id;
const idOf = (k: TenantKey, t: string) => seeded.rowIds[k][t];
const other = (k: TenantKey): TenantKey => (k === "A" ? "B" : "A");
const medico = (k: TenantKey) => asUser(seeded, k, "medico");

beforeAll(async () => {
  db = await getDb();
  seeded = await seedTenants();
  for (const k of ["A", "B"] as const) {
    await db.query("update public.profiles set doctor_id = $1 where id = $2", [idOf(k, "doctors"), seeded.users[`${k}:medico`].id]);
    await db.query("update public.reprocann_cases set doctor_id = $1 where id = $2", [idOf(k, "doctors"), idOf(k, "reprocann_cases")]);
  }
}, T);

afterAll(async () => {
  await db.end();
  await cleanupTenants();
});

async function row(t: string, id: string) {
  const { rows } = await db.query(`select to_jsonb(x) j from public.${t} x where id = $1`, [id]);
  return rows[0]?.j ?? null;
}

describe.each(["A", "B"] as const)("médico de %s", (k) => {
  const o = other(k);

  test("ve su turno y su expediente; no ve los de la otra ONG", async () => {
    for (const t of ["appointments", "reprocann_cases"]) {
      expect((await medico(k).select(t, `id=eq.${idOf(k, t)}`)).rows, `${t} propio`).toHaveLength(1);
      expect((await medico(k).select(t, `id=eq.${idOf(o, t)}`)).rows, `${t} ajeno`).toEqual([]);
    }
  });

  test("turno propio: puede cambiar el estado; cualquier otro campo lo rechaza el trigger", async () => {
    const id = idOf(k, "appointments");
    const ok = await medico(k).update("appointments", `id=eq.${id}`, { status: "atendido" });
    expect(ok.error).toBeUndefined();
    expect(ok.rows).toHaveLength(1);
    expect((await row("appointments", id)).status).toBe("atendido");
    const before = await row("appointments", id);
    const bad = await medico(k).update("appointments", `id=eq.${id}`, { notes: "cambiada por el médico" });
    expect(bad.error).toMatch(/no_autorizado/);
    expect(await row("appointments", id)).toEqual(before);
  });

  test("expediente propio: edita notas; no lo reasigna ni cambia el estado directo", async () => {
    const id = idOf(k, "reprocann_cases");
    const ok = await medico(k).update("reprocann_cases", `id=eq.${id}`, { notes: "nota del médico" });
    expect(ok.error).toBeUndefined();
    expect(ok.rows).toHaveLength(1);
    const before = await row("reprocann_cases", id);
    const otherContact = randomUUID();
    await db.query("insert into public.contacts (id, tenant_id, display_name) values ($1, $2, 'Otro contacto')", [otherContact, tid(k)]);
    for (const patch of [{ status: "aprobado" }, { contact_id: otherContact }, { doctor_id: null }]) {
      const bad = await medico(k).update("reprocann_cases", `id=eq.${id}`, patch);
      expect(bad.error, JSON.stringify(patch)).toMatch(/no_autorizado/);
    }
    expect(await row("reprocann_cases", id)).toEqual(before);
  });

  test("turno y expediente de la otra ONG: 0 filas en update y delete, y quedan intactos", async () => {
    for (const [t, patch] of [
      ["appointments", { status: "cancelado" }],
      ["appointments", { notes: "x" }],
      ["reprocann_cases", { notes: "x" }],
      ["reprocann_cases", { status: "aprobado" }],
    ] as const) {
      const id = idOf(o, t);
      const before = await row(t, id);
      const up = await medico(k).update(t, `id=eq.${id}`, patch);
      const del = await medico(k).remove(t, `id=eq.${id}`);
      expect(up.rows, `${t} ${JSON.stringify(patch)}`).toEqual([]);
      expect(del.rows).toEqual([]);
      expect(await row(t, id)).toEqual(before);
    }
  });

  test("advance_case sobre el expediente de la otra ONG: mismo error que con uno inexistente; el ajeno queda igual", async () => {
    const args = (caseId: string) => ({
      p_case_id: caseId,
      p_new_status: "rechazado",
      p_approved_at: null,
      p_expires_at: null,
      p_events: [],
      p_omit_pending: false,
      p_from_status: "nuevo",
    });
    const before = await row("reprocann_cases", idOf(o, "reprocann_cases"));
    const foreign = await medico(k).rpc("advance_case", args(idOf(o, "reprocann_cases")));
    const missing = await medico(k).rpc("advance_case", args(randomUUID()));
    expect(foreign.error).toBeTruthy();
    expect({ status: foreign.status, error: foreign.error }).toEqual({ status: missing.status, error: missing.error });
    expect(await row("reprocann_cases", idOf(o, "reprocann_cases"))).toEqual(before);
  });
});
