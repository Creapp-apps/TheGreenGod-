import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

type Call = { client: string; table: string; op: string; payload?: unknown; filters: unknown[][] };
const calls = vi.hoisted(() => [] as Call[]);
const auth = vi.hoisted(() => ({ user: true }));

function makeClient(client: string) {
  return {
    auth: { getUser: async () => ({ data: { user: auth.user ? { id: "u1" } : null } }) },
    storage: { from: () => ({ remove: async () => ({ error: null }) }) },
    from: (table: string) => {
      const call: Call = { client, table, op: "select", filters: [] };
      calls.push(call);
      const settle = () => ({
        data: call.op === "insert" ? { id: "d1" } : table === "doctors" ? { full_name: "Dra. Paz" } : null,
        error: null,
      });
      const b: Record<string, unknown> = {};
      for (const m of ["select", "insert", "update", "delete"]) {
        b[m] = (payload?: unknown) => {
          if (m !== "select") {
            call.op = m;
            call.payload = payload;
          }
          return b;
        };
      }
      for (const m of ["eq", "or", "gte", "limit", "order"]) {
        b[m] = (...args: unknown[]) => {
          call.filters.push([m, ...args]);
          return b;
        };
      }
      b.single = async () => settle();
      b.maybeSingle = async () => settle();
      b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
        Promise.resolve(settle()).then(res, rej);
      return b;
    },
  };
}

const roleState = vi.hoisted(() => ({ profile: { role: "presidente", doctor_id: null as string | null, active: true } }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => ({})),
  requireAnyPermission: vi.fn(async () => roleState.profile),
  canProfile: (p: { role: string }, perm: string) => p.role === "presidente" && perm === "medicos.ver",
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => makeClient("server"),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => makeClient("admin"),
}));

import {
  createDoctor,
  deleteDoctor,
  removeTimeOff,
  setDoctorActive,
  setDoctorAvailability,
  addTimeOff,
  getDoctor,
} from "./actions";

beforeEach(() => {
  calls.length = 0;
  auth.user = true;
});

describe("createDoctor", () => {
  test("inserta con active default true", async () => {
    const r = await createDoctor({ full_name: "Dra. Paz" });
    expect(r).toEqual({ ok: true, doctorId: "d1" });
    const ins = calls.find((c) => c.table === "doctors" && c.op === "insert");
    expect(ins?.payload).toMatchObject({ full_name: "Dra. Paz", active: true });
  });
});

describe("setDoctorAvailability", () => {
  test("borra bloques previos del médico y reinserta", async () => {
    const blocks = [{ weekday: 1, start_time: "09:00", end_time: "12:00", slot_minutes: 20 }];
    const r = await setDoctorAvailability("d1", blocks);
    expect(r.ok).toBe(true);
    const avail = calls.filter((c) => c.table === "doctor_availability");
    expect(avail.map((c) => c.op)).toEqual(["delete", "insert"]);
    expect(avail[0].client).toBe("admin");
    expect(avail[0].filters).toContainEqual(["eq", "doctor_id", "d1"]);
    expect(avail[1].payload).toEqual([{ ...blocks[0], doctor_id: "d1" }]);
  });
});

describe("setDoctorActive", () => {
  test("hace update de active, sin delete", async () => {
    await setDoctorActive("d1", false);
    const c = calls.filter((x) => x.table === "doctors");
    expect(c).toHaveLength(1);
    expect(c[0].op).toBe("update");
    expect(c[0].payload).toEqual({ active: false });
    expect(calls.some((x) => x.op === "delete")).toBe(false);
  });
});

describe("setDoctorAvailability validación", () => {
  const ok = { weekday: 1, start_time: "09:00", end_time: "12:00", slot_minutes: 20 };
  test.each([
    ["start >= end", { ...ok, start_time: "12:00" }],
    ["weekday fuera de rango", { ...ok, weekday: 7 }],
    ["slot_minutes 0", { ...ok, slot_minutes: 0 }],
    ["slot_minutes no entero", { ...ok, slot_minutes: 7.5 }],
  ])("%s -> disponibilidad_invalida sin tocar la DB", async (_n, bad) => {
    const r = await setDoctorAvailability("d1", [ok, bad]);
    expect(r).toEqual({ ok: false, error: "disponibilidad_invalida" });
    expect(calls.some((c) => c.op === "delete" || c.op === "insert")).toBe(false);
  });
});

describe("no autenticado", () => {
  test("setDoctorAvailability -> no_autorizado, sin ops en admin", async () => {
    auth.user = false;
    const r = await setDoctorAvailability("d1", []);
    expect(r).toEqual({ ok: false, error: "no_autorizado" });
    expect(calls.filter((c) => c.client === "admin")).toHaveLength(0);
  });
  test("removeTimeOff -> no_autorizado, sin ops en admin", async () => {
    auth.user = false;
    const r = await removeTimeOff("t1");
    expect(r).toEqual({ ok: false, error: "no_autorizado" });
    expect(calls.filter((c) => c.client === "admin")).toHaveLength(0);
  });
});

describe("deleteDoctor", () => {
  test("nombre distinto → no elimina", async () => {
    const r = await deleteDoctor("d1", "dra. paz");
    expect(r).toEqual({ ok: false, error: "confirmacion_invalida" });
    expect(calls.some((c) => c.op === "delete")).toBe(false);
  });
  test("nombre exacto → elimina con service_role", async () => {
    const r = await deleteDoctor("d1", "Dra. Paz");
    expect(r).toEqual({ ok: true });
    const del = calls.find((c) => c.op === "delete");
    expect(del).toMatchObject({ client: "admin", table: "doctors" });
  });
  test("sin sesión → no_autorizado", async () => {
    auth.user = false;
    expect(await deleteDoctor("d1", "Dra. Paz")).toEqual({ ok: false, error: "no_autorizado" });
  });
});

describe("Médico: solo sus horarios", () => {
  const medico = (doctor_id: string | null) => {
    roleState.profile = { role: "medico", doctor_id, active: true };
  };
  afterEach(() => {
    roleState.profile = { role: "presidente", doctor_id: null, active: true };
  });

  test("edita la disponibilidad de su propia ficha", async () => {
    medico("d1");
    const r = await setDoctorAvailability("d1", [{ weekday: 1, start_time: "09:00", end_time: "12:00", slot_minutes: 20 }]);
    expect(r.ok).toBe(true);
  });
  test("no toca la disponibilidad de otro médico", async () => {
    medico("d1");
    expect(await setDoctorAvailability("d2", [])).toEqual({ ok: false, error: "no_autorizado" });
    expect(calls.some((c) => c.client === "admin")).toBe(false);
  });
  test("sin ficha vinculada no edita nada", async () => {
    medico(null);
    expect(await addTimeOff("d1", { date: "2026-12-10" })).toEqual({ ok: false, error: "no_autorizado" });
  });
  test("no abre la ficha de otro médico", async () => {
    medico("d1");
    expect(await getDoctor("d2")).toBeNull();
  });
});
