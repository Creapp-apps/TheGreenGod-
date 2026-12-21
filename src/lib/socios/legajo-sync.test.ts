import { describe, expect, it } from "vitest";
import type { TenantDb } from "@/lib/tenant/db";
import { syncLegajo } from "./legajo-sync";

type Op = { table: string; op: string; value: unknown };

/** Doble mínimo: devuelve `active` como expediente vigente y anota cada escritura. */
function fakeDb(active: Record<string, unknown>) {
  const ops: Op[] = [];
  const from = (table: string) => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "not"]) chain[m] = () => chain;
    for (const op of ["insert", "update"]) chain[op] = (value: unknown) => (ops.push({ table, op, value }), chain);
    chain.maybeSingle = async () => ({ data: table === "reprocann_cases" ? active : null });
    chain.then = (ok: (v: unknown) => unknown) => ok({ error: null });
    return chain;
  };
  return { db: { from } as unknown as TenantDb, ops };
}

const ids = { memberId: "m", contactId: "c" };
const legajo = { tramite: "REAL-1", emision: "2026-05-01", vencimiento: "2029-05-01" };
const loaded = { id: "k", status: "aprobado", codigo_vinculacion: "PRUEBA-0001", notes: "Trámite N° PRUEBA-0001. Cargado desde el legajo." };

describe("syncLegajo con expediente ya cargado", () => {
  it("actualiza el que cargó el legajo y reprograma los avisos", async () => {
    const { db, ops } = fakeDb(loaded);
    expect((await syncLegajo(db, "t", ids, legajo)).case).toBe(true);
    expect(ops.find((o) => o.table === "reprocann_cases")?.value).toMatchObject({ codigo_vinculacion: "REAL-1", approved_at: "2026-05-01", expires_at: "2029-05-01" });
    expect(ops.find((o) => o.table === "case_events" && o.op === "update")?.value).toEqual({ status: "omitido" });
  });

  it("no pisa un código que el equipo cambió en el expediente", async () => {
    const { db, ops } = fakeDb({ ...loaded, codigo_vinculacion: "OTRO" });
    await syncLegajo(db, "t", ids, legajo);
    expect(ops).toEqual([]);
  });
});
