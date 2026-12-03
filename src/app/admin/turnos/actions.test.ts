import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

type Call = { table: string; op: string; payload?: unknown; filters: unknown[][] };
const calls = vi.hoisted(() => [] as Call[]);
const state = vi.hoisted(() => ({
  user: true,
  tables: {} as Record<string, { data?: unknown; error?: unknown }>,
  insertError: null as unknown,
}));

function makeClient() {
  return {
    auth: { getUser: async () => ({ data: { user: state.user ? { id: "u1" } : null } }) },
    from: (table: string) => {
      const call: Call = { table, op: "select", filters: [] };
      calls.push(call);
      const settle = () => {
        if (call.op === "insert" && table === "appointments") {
          return state.insertError
            ? { data: null, error: state.insertError }
            : { data: { id: "a1" }, error: null };
        }
        const t = state.tables[table] ?? {};
        return { data: t.data ?? null, error: t.error ?? null };
      };
      const b: Record<string, unknown> = {};
      for (const m of ["select", "insert", "update"]) {
        b[m] = (payload?: unknown) => {
          if (m !== "select") {
            call.op = m;
            call.payload = payload;
          }
          return b;
        };
      }
      for (const m of ["eq", "or", "not", "in", "gte", "lte", "lt", "order", "limit", "range"]) {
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

vi.mock("server-only", () => ({}));
const adminDelete = vi.hoisted(() => ({
  result: { data: [{ id: "a1", doctor_id: "d1" }], error: null } as { data: unknown; error: unknown },
  calls: 0,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      delete: () => ({
        eq: () => ({
          select: async () => {
            adminDelete.calls++;
            return adminDelete.result;
          },
        }),
      }),
    }),
  }),
}));
const roleState = vi.hoisted(() => ({ profile: { role: "presidente", doctor_id: null as string | null, active: true } }));
vi.mock("@/lib/auth/roles", () => ({ requirePermission: vi.fn(async () => ({})), requireAnyPermission: vi.fn(async () => roleState.profile) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerClient: async () => makeClient() }));
vi.mock("@/lib/time/zone", async (orig) => ({
  ...(await orig<typeof import("@/lib/time/zone")>()),
  getClubTz: async () => "America/Argentina/Buenos_Aires",
}));

import { getFreeSlots, getLinkCodes, getAppointment, getContactNames, listAppointments, bookAppointment, deleteAppointment, rescheduleAppointment, getDoctorAgenda, setAppointmentStatus, updateAppointmentDetails } from "./actions";

// Lunes 2026-11-30, 09:00-10:00 ART (UTC-3), slots de 20 min.
const AV = [{ weekday: 1, start_time: "09:00", end_time: "10:00", slot_minutes: 20 }];
const OK_START = "2026-11-30T12:00:00.000Z"; // 09:00 ART
const input = (over: Record<string, unknown> = {}) => ({
  doctorId: "d1",
  startsAt: OK_START,
  durationMin: 20,
  contact: { contactId: "c1" },
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T12:00:00Z"));
  calls.length = 0;
  state.user = true;
  state.insertError = null;
  state.tables = {
    doctors: { data: { id: "d1", fee_amount: 15000, active: true } },
    doctor_availability: { data: AV },
    doctor_time_off: { data: [] },
  };
});

describe("bookAppointment", () => {
  test("inserta pendiente_pago con fee copiado y ends_at calculado", async () => {
    const r = await bookAppointment(input());
    expect(r).toEqual({ ok: true, appointmentId: "a1" });
    const ins = calls.find((c) => c.table === "appointments" && c.op === "insert");
    expect(ins?.payload).toMatchObject({
      doctor_id: "d1",
      contact_id: "c1",
      status: "pendiente_pago",
      fee_amount: 15000,
      starts_at: OK_START,
      ends_at: "2026-11-30T12:20:00.000Z",
      created_by: "u1",
    });
  });

  test("23P01 del insert -> slot_ocupado sin explotar", async () => {
    state.insertError = { code: "23P01", message: "conflicting key value violates exclusion constraint" };
    const r = await bookAppointment(input());
    expect(r).toEqual({ ok: false, error: "slot_ocupado" });
  });

  test("slot fuera de grilla -> slot_invalido sin insert", async () => {
    const r = await bookAppointment(input({ startsAt: "2026-11-30T12:05:00.000Z" }));
    expect(r).toEqual({ ok: false, error: "slot_invalido" });
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  test("slot invalido con email no crea contacto", async () => {
    const r = await bookAppointment(
      input({ startsAt: "2026-11-30T12:05:00.000Z", contact: { email: "x@y.com" } }),
    );
    expect(r).toEqual({ ok: false, error: "slot_invalido" });
    expect(calls.some((c) => c.table === "contacts")).toBe(false);
  });

  test("email: resuelve/crea contacto e inserta turno", async () => {
    state.tables.contacts = { data: { id: "c9" } };
    const r = await bookAppointment(input({ contact: { email: "x@y.com", display_name: "Ana" } }));
    expect(r).toEqual({ ok: true, appointmentId: "a1" });
    expect(calls.some((c) => c.table === "contacts" && c.op === "insert")).toBe(true);
    const ins = calls.find((c) => c.table === "appointments" && c.op === "insert");
    expect(ins?.payload).toMatchObject({ contact_id: "c9" });
  });

  test("turno activo solapado -> slot_invalido", async () => {
    state.tables.appointments = {
      data: [{ id: "x", starts_at: OK_START, ends_at: "2026-11-30T12:20:00.000Z", status: "confirmado" }],
    };
    expect(await bookAppointment(input())).toEqual({ ok: false, error: "slot_invalido" });
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  test("time_off -> slot_invalido", async () => {
    state.tables.doctor_time_off = { data: [{ date: "2026-11-30", start_time: null, end_time: null }] };
    expect(await bookAppointment(input())).toEqual({ ok: false, error: "slot_invalido" });
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  test("medico inactivo -> medico_inactivo", async () => {
    state.tables.doctors = { data: { id: "d1", fee_amount: 1, active: false } };
    expect(await bookAppointment(input())).toEqual({ ok: false, error: "medico_inactivo" });
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  test("error de DB al cargar agenda -> agenda_error", async () => {
    state.tables.appointments = { error: { message: "boom" } };
    expect(await bookAppointment(input())).toEqual({ ok: false, error: "agenda_error" });
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  test("sin usuario -> no_autorizado", async () => {
    state.user = false;
    expect(await bookAppointment(input())).toEqual({ ok: false, error: "no_autorizado" });
  });
});

describe("setAppointmentStatus", () => {
  test("atender sobre confirmado -> update a atendido", async () => {
    state.tables.appointments = { data: { status: "confirmado", doctor_id: "d1" } };
    const r = await setAppointmentStatus("a1", "atender");
    expect(r).toEqual({ ok: true });
    const upd = calls.find((c) => c.table === "appointments" && c.op === "update");
    expect(upd?.payload).toMatchObject({ status: "atendido" });
  });

  test("evento inválido -> transicion_invalida sin update", async () => {
    state.tables.appointments = { data: { status: "pendiente_pago", doctor_id: "d1" } };
    const r = await setAppointmentStatus("a1", "atender");
    expect(r).toEqual({ ok: false, error: "transicion_invalida" });
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });
});

describe("getDoctorAgenda", () => {
  test("arma slots de la disponibilidad y devuelve turnos", async () => {
    state.tables.appointments = {
      data: [{ id: "a1", starts_at: OK_START, ends_at: "2026-11-30T12:20:00.000Z", status: "confirmado" }],
    };
    const r = await getDoctorAgenda("d1", { from: "2026-11-30", to: "2026-11-30" });
    expect(r.slots.map((s) => s.starts_at)).toEqual([
      "2026-11-30T12:20:00.000Z",
      "2026-11-30T12:40:00.000Z",
    ]);
    expect(r.appointments).toHaveLength(1);
  });
});

describe("getDoctorAgenda con cancelados/ausentes", () => {
  test("los devuelve para mostrarlos, pero no bloquean el hueco", async () => {
    state.tables.appointments = {
      data: [
        { id: "a1", starts_at: OK_START, ends_at: "2026-11-30T12:20:00.000Z", status: "cancelado" },
        { id: "a2", starts_at: "2026-11-30T12:20:00.000Z", ends_at: "2026-11-30T12:40:00.000Z", status: "ausente" },
      ],
    };
    const r = await getDoctorAgenda("d1", { from: "2026-11-30", to: "2026-11-30" });
    expect(r.appointments.map((a) => a.status)).toEqual(["cancelado", "ausente"]);
    expect(r.slots.map((s) => s.starts_at)).toContain(OK_START);
    const q = calls.find((c) => c.table === "appointments");
    expect(q?.filters.some((f) => f[0] === "not" && f[1] === "status")).toBe(false);
  });
});

describe("updateAppointmentDetails", () => {
  beforeEach(() => {
    calls.length = 0;
    state.user = true;
    state.tables = {};
  });
  test("0 filas -> no_encontrado", async () => {
    state.tables.appointments = { data: [] };
    expect(await updateAppointmentDetails("x", { notes: "n" })).toEqual({ ok: false, error: "no_encontrado" });
  });
  test("1 fila -> ok", async () => {
    state.tables.appointments = { data: [{ id: "a1" }] };
    expect(await updateAppointmentDetails("a1", { notes: "n" })).toEqual({ ok: true });
  });
  test("url peligrosa -> url_invalida, sin update", async () => {
    const r = await updateAppointmentDetails("a1", { meeting_url: "javascript:alert(1)" });
    expect(r).toEqual({ ok: false, error: "url_invalida" });
    expect(calls.length).toBe(0);
  });
});

describe("bookAppointment url", () => {
  test("meeting_url peligrosa -> url_invalida", async () => {
    state.user = true;
    expect(await bookAppointment(input({ meeting_url: "javascript:alert(1)" }))).toEqual({
      ok: false,
      error: "url_invalida",
    });
  });
});

describe("deleteAppointment", () => {
  beforeEach(() => {
    adminDelete.calls = 0;
    adminDelete.result = { data: [{ id: "a1", doctor_id: "d1" }], error: null };
  });
  test("borra por service_role -> ok", async () => {
    expect(await deleteAppointment("a1")).toEqual({ ok: true });
    expect(adminDelete.calls).toBe(1);
  });
  test("0 filas -> no_encontrado", async () => {
    adminDelete.result = { data: [], error: null };
    expect(await deleteAppointment("x")).toEqual({ ok: false, error: "no_encontrado" });
  });
  test("error de DB -> error", async () => {
    adminDelete.result = { data: null, error: { message: "boom" } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await deleteAppointment("a1")).toEqual({ ok: false, error: "error" });
  });
});

describe("bookAppointment pasado", () => {
  test("horario pasado -> slot_pasado", async () => {
    const r = await bookAppointment(input({ startsAt: "2026-11-28T12:00:00.000Z" }));
    expect(r).toEqual({ ok: false, error: "slot_pasado" });
  });
});

describe("rescheduleAppointment", () => {
  beforeEach(() => {
    calls.length = 0;
    state.user = true;
    state.tables = {};
  });
  test("sin sesión -> no_autorizado", async () => {
    state.user = false;
    expect(await rescheduleAppointment("a1", OK_START)).toEqual({ ok: false, error: "no_autorizado" });
  });
  test("turno inexistente -> no_encontrado", async () => {
    expect(await rescheduleAppointment("a1", OK_START)).toEqual({ ok: false, error: "no_encontrado" });
  });
  test("horario pasado -> slot_pasado", async () => {
    state.tables.appointments = {
      data: { doctor_id: "d1", starts_at: OK_START, ends_at: "2026-11-30T12:20:00.000Z", status: "confirmado" },
    };
    expect(await rescheduleAppointment("a1", "2026-11-28T12:00:00.000Z")).toEqual({ ok: false, error: "slot_pasado" });
  });
  test("médico inactivo -> medico_inactivo", async () => {
    state.tables.appointments = {
      data: { doctor_id: "d1", starts_at: OK_START, ends_at: "2026-11-30T12:20:00.000Z", status: "confirmado" },
    };
    state.tables.doctors = { data: { active: false } };
    expect(await rescheduleAppointment("a1", OK_START)).toEqual({ ok: false, error: "medico_inactivo" });
  });
  test("turno atendido no se reprograma", async () => {
    state.tables.appointments = {
      data: { doctor_id: "d1", starts_at: OK_START, ends_at: "2026-11-30T12:20:00.000Z", status: "atendido" },
    };
    expect(await rescheduleAppointment("a1", OK_START)).toEqual({ ok: false, error: "transicion_invalida" });
  });
});

describe("getLinkCodes", () => {
  test("lista vacía -> {}", async () => {
    expect(await getLinkCodes([])).toEqual({});
  });
  test("solo contactos con código", async () => {
    state.tables.reprocann_cases = {
      data: [
        { contact_id: "c1", codigo_vinculacion: "AB12-CD" },
        { contact_id: "c2", codigo_vinculacion: null },
      ],
    };
    expect(await getLinkCodes(["c1", "c2"])).toEqual({ c1: "AB12-CD" });
  });
  test("exige rol de staff: sin permiso no consulta nada", async () => {
    const roles = await import("@/lib/auth/roles");
    vi.mocked(roles.requireAnyPermission).mockRejectedValueOnce(new Error("acceso-denegado"));
    await expect(getLinkCodes(["c1"])).rejects.toThrow("acceso-denegado");
    expect(calls.filter((c) => c.table === "reprocann_cases")).toHaveLength(0);
  });
  test("sin sesión -> {}", async () => {
    state.user = false;
    expect(await getLinkCodes(["c1"])).toEqual({});
  });
});

describe("Médico: solo lo suyo", () => {
  const medico = (doctor_id: string | null) => {
    roleState.profile = { role: "medico", doctor_id, active: true };
  };
  beforeEach(() => {
    calls.length = 0;
    state.user = true;
    state.tables = {};
  });
  afterEach(() => {
    roleState.profile = { role: "presidente", doctor_id: null, active: true };
  });

  test("agenda de otro médico -> vacía, sin consultar", async () => {
    medico("d1");
    expect(await getDoctorAgenda("d2", { from: "2026-11-30", to: "2026-11-30" })).toEqual({ slots: [], appointments: [] });
    expect(calls).toHaveLength(0);
  });
  test("médico sin ficha vinculada -> nada", async () => {
    medico(null);
    expect(await getDoctorAgenda("d1", { from: "2026-11-30", to: "2026-11-30" })).toEqual({ slots: [], appointments: [] });
    expect(await listAppointments()).toEqual([]);
    expect(await getContactNames(["c1"])).toEqual({});
  });
  test("no cambia el estado del turno de otro médico", async () => {
    medico("d1");
    state.tables.appointments = { data: { status: "confirmado", doctor_id: "d2" } };
    expect(await setAppointmentStatus("a1", "ausente")).toEqual({ ok: false, error: "no_autorizado" });
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });
  test("sí marca ausente su propio turno", async () => {
    medico("d1");
    state.tables.appointments = { data: { status: "confirmado", doctor_id: "d1" } };
    expect(await setAppointmentStatus("a1", "ausente")).toEqual({ ok: true });
  });
  test("getAppointment de otro médico -> null", async () => {
    medico("d1");
    state.tables.appointments = { data: { id: "a1", doctor_id: "d2" } };
    expect(await getAppointment("a1")).toBeNull();
  });
  test("listAppointments fuerza su propio médico aunque pida otro", async () => {
    medico("d1");
    state.tables.appointments = { data: [] };
    await listAppointments({ doctorId: "d2" });
    const q = calls.find((c) => c.table === "appointments");
    expect(q?.filters).toContainEqual(["eq", "doctor_id", "d1"]);
  });
});

describe("getFreeSlots", () => {
  beforeEach(() => {
    calls.length = 0;
    state.user = true;
  });
  test("fecha inválida", async () => {
    expect(await getFreeSlots("d1", "mañana")).toEqual({ ok: false, error: "slot_invalido" });
  });
  test("devuelve solo horarios futuros de esa fecha", async () => {
    state.tables.appointments = { data: [] };
    // "ahora" del test es 2026-11-29 12:00Z: el lunes 30 hay horarios libres
    const r = await getFreeSlots("d1", "2026-11-30");
    expect(r.ok).toBe(true);
    expect((r.slots ?? []).length).toBeGreaterThan(0);
    expect((r.slots ?? []).every((s) => Date.parse(s.starts_at) > Date.now())).toBe(true);
  });
  test("un horario pasado no se ofrece", async () => {
    state.tables.appointments = { data: [] };
    const r = await getFreeSlots("d1", "2026-11-28");
    expect(r.slots ?? []).toEqual([]);
  });
});
