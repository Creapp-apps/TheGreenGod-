import { beforeEach, describe, expect, it, vi } from "vitest";

const D1 = "11111111-1111-4111-8111-111111111111";
const D2 = "22222222-2222-4222-8222-222222222222";
const M1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const M2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C1 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const C2 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const state = vi.hoisted(() => ({
  perm: true,
  tables: {} as Record<string, Record<string, unknown>[]>,
  updates: [] as { table: string; patch: Record<string, unknown>; where: Record<string, unknown> }[],
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/push/send", () => ({ notifyPush: vi.fn(async () => {}) }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: async () => {
    if (!state.perm) throw new Error("forbidden");
    return { id: "u1", tenantId: "t1", full_name: "Admin Uno" };
  },
}));
vi.mock("@/lib/tenant/db", () => ({
  getTenantDb: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      let patch: Record<string, unknown> | null = null;
      const where: Record<string, unknown> = {};
      const rows = () => state.tables[table] ?? [];
      const finish = () => {
        if (patch) {
          state.updates.push({ table, patch, where });
          return { error: null };
        }
        return { data: rows(), error: null };
      };
      q.select = () => q;
      q.update = (p: Record<string, unknown>) => ((patch = p), q);
      q.in = (k: string, v: unknown) => ((where[k] = v), q);
      q.eq = (k: string, v: unknown) => ((where[k] = v), q);
      q.then = (res: (v: unknown) => unknown) => Promise.resolve(finish()).then(res);
      return q;
    },
  }),
}));

import { transferPatients } from "./transfer-actions";

beforeEach(() => {
  state.perm = true;
  state.updates = [];
  state.tables = {
    doctors: [{ id: D1, full_name: "Dr. Uno", active: true }, { id: D2, full_name: "Dra. Dos", active: false }],
    members: [
      { id: M1, contact_id: C1, treating_doctor_id: D2, delegated_doctor_ids: [], transfer_log: [] },
      { id: M2, contact_id: C2, treating_doctor_id: D2, delegated_doctor_ids: [], transfer_log: [] },
    ],
    appointments: [{ id: "x", contact_id: C1, doctor_id: D2, status: "atendido", starts_at: "2020-01-01T00:00:00Z" }],
    reprocann_cases: [{ id: "k", contact_id: C1, doctor_id: D2, status: "consentimiento" }],
  };
});

describe("transferPatients", () => {
  it("sin permiso de editar socios: no hace nada", async () => {
    state.perm = false;
    await expect(transferPatients([M1], D1)).rejects.toThrow();
    expect(state.updates).toHaveLength(0);
  });
  it("rechaza ids que no son UUID, lista vacía y destino inválido", async () => {
    expect(await transferPatients(["x"], D1)).toEqual({ ok: false, error: "datos_invalidos" });
    expect(await transferPatients([], D1)).toEqual({ ok: false, error: "datos_invalidos" });
    expect(await transferPatients([M1], "nope")).toEqual({ ok: false, error: "datos_invalidos" });
  });
  it("el destino debe ser un médico activo de la ONG", async () => {
    expect(await transferPatients([M1], D2)).toEqual({ ok: false, error: "medico_invalido" }); // inactivo
    expect(await transferPatients([M1], "33333333-3333-4333-8333-333333333333")).toEqual({ ok: false, error: "medico_invalido" }); // de otra ONG
    expect(state.updates).toHaveLength(0);
  });
  it("traslada: nuevo tratante, el anterior queda delegado, historial y trámites abiertos", async () => {
    const r = await transferPatients([M1, M2], D1);
    expect(r).toMatchObject({ ok: true, moved: 2, failed: 0, cases: 1 });
    const m = state.updates.find((u) => u.table === "members" && u.where.id === M1)!;
    expect(m.patch.treating_doctor_id).toBe(D1);
    expect(m.patch.delegated_doctor_ids).toEqual([D2]);
    expect((m.patch.transfer_log as { to: string; by_name: string }[])[0]).toMatchObject({ to: D1, by_name: "Admin Uno" });
    expect(state.updates.some((u) => u.table === "reprocann_cases" && u.patch.doctor_id === D1)).toBe(true);
  });
});
