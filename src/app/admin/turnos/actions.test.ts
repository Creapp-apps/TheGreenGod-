import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { assertAllScoped, type RecordedRequest } from "@/lib/tenant/testing/instrumented";
import { fakeRestTenantDb } from "@/lib/tenant/testing/fake-rest";

type Call = { table: string; op: string; payload?: unknown; filters: unknown[][] };
const calls = vi.hoisted(() => [] as Call[]);
const state = vi.hoisted(() => ({
  fake: null as unknown,
  dbIds: [] as string[],
  tables: {} as Record<string, { data?: unknown; error?: unknown }>,
  insertError: null as unknown,
}));

function makeClient() {
  return {
    from: (table: string) => {
      const call: Call = { table, op: "select", filters: [] };
      calls.push(call);
      const settle = () => {
        if (call.op === "insert" && table === "appointments") {
          return state.insertError
            ? { data: null, error: state.insertError }
            : { data: { id: A1 }, error: null };
        }
        const t = state.tables[table] ?? {};
        return { data: t.data ?? null, error: t.error ?? null };
      };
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
const roleState = vi.hoisted(() => ({ profile: { role: "presidente", doctor_id: null as string | null, active: true } }));
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const D1 = "44444444-4444-4444-8444-444444444441";
const D2 = "44444444-4444-4444-8444-444444444442";
const A1 = "55555555-5555-4555-8555-555555555551";
const C1 = "66666666-6666-4666-8666-666666666661";
const C2 = "66666666-6666-4666-8666-666666666662";
const prof = () => ({ ...roleState.profile, id: "u1", full_name: null, tenantId: "11111111-1111-4111-8111-111111111111" });
vi.mock("@/lib/auth/roles", () => ({ requirePermission: vi.fn(async () => prof()), requireAnyPermission: vi.fn(async () => prof()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/tenant/db", async (orig) => ({
  ...(await orig<object>()),
  getTenantDb: (id: string) => {
    state.dbIds.push(id);
    return state.fake ?? makeClient();
  },
}));
vi.mock("@/lib/time/zone", async (orig) => ({
  ...(await orig<typeof import("@/lib/time/zone")>()),
  getClubTz: async () => "America/Argentina/Buenos_Aires",
}));

import { searchContacts, getRescheduleSlots, getFreeSlots, getLinkCodes, getAppointment, getContactNames, listAppointments, bookAppointment, deleteAppointment, rescheduleAppointment, getDoctorAgenda, setAppointmentStatus, updateAppointmentDetails } from "./actions";

// Lunes 2026-11-30, 09:00-10:00 ART (UTC-3), slots de 20 min.
const AV = [{ weekday: 1, start_time: "09:00", end_time: "10:00", slot_minutes: 20 }];
const OK_START = "2026-11-30T12:00:00.000Z"; // 09:00 ART
const input = (over: Record<string, unknown> = {}) => ({
  doctorId: D1,
  startsAt: OK_START,
  durationMin: 20,
  contact: { contactId: C1 },
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T12:00:00Z"));
  calls.length = 0;
  state.insertError = null;
  state.tables = {
    contacts: { data: { id: C1 } },
    doctors: { data: { id: D1, fee_amount: 15000, active: true } },
    doctor_availability: { data: AV },
    doctor_time_off: { data: [] },
  };
});

describe("bookAppointment", () => {
  test("inserta pendiente_pago con fee copiado y ends_at calculado", async () => {
    const r = await bookAppointment(input());
    expect(r).toEqual({ ok: true, appointmentId: A1 });
    const ins = calls.find((c) => c.table === "appointments" && c.op === "insert");
    expect(ins?.payload).toMatchObject({
      doctor_id: D1,
      contact_id: C1,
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
    expect(r).toEqual({ ok: true, appointmentId: A1 });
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
    state.tables.doctors = { data: { id: D1, fee_amount: 1, active: false } };
    expect(await bookAppointment(input())).toEqual({ ok: false, error: "medico_inactivo" });
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  test("error de DB al cargar agenda -> agenda_error", async () => {
    state.tables.appointments = { error: { message: "boom" } };
    expect(await bookAppointment(input())).toEqual({ ok: false, error: "agenda_error" });
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });
});

describe("setAppointmentStatus", () => {
  test("atender sobre confirmado -> update a atendido", async () => {
    state.tables.appointments = { data: { status: "confirmado", doctor_id: D1 } };
    const r = await setAppointmentStatus(A1, "atender");
    expect(r).toEqual({ ok: true });
    const upd = calls.find((c) => c.table === "appointments" && c.op === "update");
    expect(upd?.payload).toMatchObject({ status: "atendido" });
  });

  test("evento inválido -> transicion_invalida sin update", async () => {
    state.tables.appointments = { data: { status: "pendiente_pago", doctor_id: D1 } };
    const r = await setAppointmentStatus(A1, "atender");
    expect(r).toEqual({ ok: false, error: "transicion_invalida" });
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });
});

describe("getDoctorAgenda", () => {
  test("arma slots de la disponibilidad y devuelve turnos", async () => {
    state.tables.appointments = {
      data: [{ id: A1, starts_at: OK_START, ends_at: "2026-11-30T12:20:00.000Z", status: "confirmado" }],
    };
    const r = await getDoctorAgenda(D1, { from: "2026-11-30", to: "2026-11-30" });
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
        { id: A1, starts_at: OK_START, ends_at: "2026-11-30T12:20:00.000Z", status: "cancelado" },
        { id: "a2", starts_at: "2026-11-30T12:20:00.000Z", ends_at: "2026-11-30T12:40:00.000Z", status: "ausente" },
      ],
    };
    const r = await getDoctorAgenda(D1, { from: "2026-11-30", to: "2026-11-30" });
    expect(r.appointments.map((a) => a.status)).toEqual(["cancelado", "ausente"]);
    expect(r.slots.map((s) => s.starts_at)).toContain(OK_START);
    const q = calls.find((c) => c.table === "appointments");
    expect(q?.filters.some((f) => f[0] === "not" && f[1] === "status")).toBe(false);
  });
});

describe("updateAppointmentDetails", () => {
  beforeEach(() => {
    calls.length = 0;
      state.tables = {};
  });
  test("0 filas -> no_encontrado", async () => {
    state.tables.appointments = { data: [] };
    expect(await updateAppointmentDetails("x", { notes: "n" })).toEqual({ ok: false, error: "no_encontrado" });
  });
  test("1 fila -> ok", async () => {
    state.tables.appointments = { data: [{ id: A1 }] };
    expect(await updateAppointmentDetails(A1, { notes: "n" })).toEqual({ ok: true });
  });
  test("url peligrosa -> url_invalida, sin update", async () => {
    const r = await updateAppointmentDetails(A1, { meeting_url: "javascript:alert(1)" });
    expect(r).toEqual({ ok: false, error: "url_invalida" });
    expect(calls.length).toBe(0);
  });
});

describe("bookAppointment url", () => {
  test("meeting_url peligrosa -> url_invalida", async () => {
      expect(await bookAppointment(input({ meeting_url: "javascript:alert(1)" }))).toEqual({
      ok: false,
      error: "url_invalida",
    });
  });
});

describe("deleteAppointment", () => {
  beforeEach(() => {
    state.tables = { appointments: { data: [{ id: A1, doctor_id: D1 }] } };
  });
  test("borra por getTenantDb de la ONG de la sesión -> ok", async () => {
    state.dbIds = [];
    expect(await deleteAppointment(A1)).toEqual({ ok: true });
    expect(calls.filter((c) => c.table === "appointments" && c.op === "delete")).toHaveLength(1);
    expect(new Set(state.dbIds)).toEqual(new Set([A]));
  });
  test("0 filas o id no uuid -> no_encontrado", async () => {
    state.tables = { appointments: { data: [] } };
    expect(await deleteAppointment(A1)).toEqual({ ok: false, error: "no_encontrado" });
    calls.length = 0;
    expect(await deleteAppointment("x")).toEqual({ ok: false, error: "no_encontrado" });
    expect(calls).toHaveLength(0);
  });
  test("error de DB -> error", async () => {
    state.tables = { appointments: { error: { message: "boom" } } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await deleteAppointment(A1)).toEqual({ ok: false, error: "error" });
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
      state.tables = {};
  });
  test("turno inexistente -> no_encontrado", async () => {
    expect(await rescheduleAppointment(A1, OK_START)).toEqual({ ok: false, error: "no_encontrado" });
  });
  test("horario pasado -> slot_pasado", async () => {
    state.tables.appointments = {
      data: { doctor_id: D1, starts_at: OK_START, ends_at: "2026-11-30T12:20:00.000Z", status: "confirmado" },
    };
    expect(await rescheduleAppointment(A1, "2026-11-28T12:00:00.000Z")).toEqual({ ok: false, error: "slot_pasado" });
  });
  test("médico inactivo -> medico_inactivo", async () => {
    state.tables.appointments = {
      data: { doctor_id: D1, starts_at: OK_START, ends_at: "2026-11-30T12:20:00.000Z", status: "confirmado" },
    };
    state.tables.doctors = { data: { active: false } };
    expect(await rescheduleAppointment(A1, OK_START)).toEqual({ ok: false, error: "medico_inactivo" });
  });
  test("turno atendido no se reprograma", async () => {
    state.tables.appointments = {
      data: { doctor_id: D1, starts_at: OK_START, ends_at: "2026-11-30T12:20:00.000Z", status: "atendido" },
    };
    expect(await rescheduleAppointment(A1, OK_START)).toEqual({ ok: false, error: "transicion_invalida" });
  });
});

describe("getLinkCodes", () => {
  test("lista vacía -> {}", async () => {
    expect(await getLinkCodes([])).toEqual({});
  });
  test("solo contactos con código", async () => {
    state.tables.reprocann_cases = {
      data: [
        { contact_id: C1, codigo_vinculacion: "AB12-CD" },
        { contact_id: C2, codigo_vinculacion: null },
      ],
    };
    expect(await getLinkCodes([C1, C2])).toEqual({ [C1]: "AB12-CD" });
  });
  test("exige rol de staff: sin permiso no consulta nada", async () => {
    const roles = await import("@/lib/auth/roles");
    vi.mocked(roles.requireAnyPermission).mockRejectedValueOnce(new Error("acceso-denegado"));
    await expect(getLinkCodes([C1])).rejects.toThrow("acceso-denegado");
    expect(calls.filter((c) => c.table === "reprocann_cases")).toHaveLength(0);
  });
});

describe("Médico: solo lo suyo", () => {
  const medico = (doctor_id: string | null) => {
    roleState.profile = { role: "medico", doctor_id, active: true };
  };
  beforeEach(() => {
    calls.length = 0;
      state.tables = {};
  });
  afterEach(() => {
    roleState.profile = { role: "presidente", doctor_id: null, active: true };
  });

  test("agenda de otro médico -> vacía, sin consultar", async () => {
    medico(D1);
    expect(await getDoctorAgenda(D2, { from: "2026-11-30", to: "2026-11-30" })).toEqual({ slots: [], appointments: [] });
    expect(calls).toHaveLength(0);
  });
  test("médico sin ficha vinculada -> nada", async () => {
    medico(null);
    expect(await getDoctorAgenda(D1, { from: "2026-11-30", to: "2026-11-30" })).toEqual({ slots: [], appointments: [] });
    expect(await listAppointments()).toEqual([]);
    expect(await getContactNames([C1])).toEqual({});
  });
  test("no cambia el estado del turno de otro médico", async () => {
    medico(D1);
    state.tables.appointments = { data: { status: "confirmado", doctor_id: D2 } };
    expect(await setAppointmentStatus(A1, "ausente")).toEqual({ ok: false, error: "no_autorizado" });
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });
  test("sí marca ausente su propio turno", async () => {
    medico(D1);
    state.tables.appointments = { data: { status: "confirmado", doctor_id: D1 } };
    expect(await setAppointmentStatus(A1, "ausente")).toEqual({ ok: true });
  });
  test("getAppointment de otro médico -> null", async () => {
    medico(D1);
    state.tables.appointments = { data: { id: A1, doctor_id: D2 } };
    expect(await getAppointment(A1)).toBeNull();
  });
  test("listAppointments fuerza su propio médico aunque pida otro", async () => {
    medico(D1);
    state.tables.appointments = { data: [] };
    await listAppointments({ doctorId: D2 });
    const q = calls.find((c) => c.table === "appointments");
    expect(q?.filters).toContainEqual(["eq", "doctor_id", D1]);
  });
});

describe("getFreeSlots", () => {
  beforeEach(() => {
    calls.length = 0;
    });
  test("fecha inválida", async () => {
    expect(await getFreeSlots(D1, "mañana")).toEqual({ ok: false, error: "slot_invalido" });
  });
  test("devuelve solo horarios futuros de esa fecha", async () => {
    state.tables.appointments = { data: [] };
    // "ahora" del test es 2026-11-29 12:00Z: el lunes 30 hay horarios libres
    const r = await getFreeSlots(D1, "2026-11-30");
    expect(r.ok).toBe(true);
    expect((r.slots ?? []).length).toBeGreaterThan(0);
    expect((r.slots ?? []).every((s) => Date.parse(s.starts_at) > Date.now())).toBe(true);
  });
  test("un horario pasado no se ofrece", async () => {
    state.tables.appointments = { data: [] };
    const r = await getFreeSlots(D1, "2026-11-28");
    expect(r.slots ?? []).toEqual([]);
  });
});

describe("aislamiento por ONG (getTenantDb real en modo filter sobre un fetch simulado)", () => {
  let requests: RecordedRequest[];
  let exists: boolean;
  const FUTURE = "2030-01-07T12:00:00.000Z"; // lunes 09:00 ART
  const appt = { id: A1, doctor_id: D1, contact_id: C1, status: "confirmado", starts_at: FUTURE, ends_at: "2030-01-07T12:20:00.000Z" };
  beforeEach(() => {
    exists = true;
    state.dbIds = [];
    roleState.profile = { role: "presidente", doctor_id: null, active: true };
    vi.setSystemTime(new Date("2029-12-01T12:00:00Z"));
    const f = fakeRestTenantDb(A, (table, method) => {
      if (!exists) return [];
      if (table === "appointments") return method === "GET" ? [appt] : [{ id: A1, doctor_id: D1 }];
      if (table === "doctors") return [{ id: D1, active: true, fee_amount: 1 }];
      if (table === "contacts") return [{ id: C1, display_name: "Ana" }];
      if (table === "doctor_availability") return [{ weekday: 1, start_time: "09:00", end_time: "10:00", slot_minutes: 20 }];
      return [];
    });
    state.fake = f.db;
    requests = f.requests;
  });
  afterAll(() => {
    state.fake = null;
  });

  test("todas las actions quedan acotadas a A y solo piden getTenantDb(A)", async () => {
    await getDoctorAgenda(D1, { from: "2030-01-07", to: "2030-01-07" });
    await bookAppointment(input({ startsAt: "2030-01-07T12:20:00.000Z", leadId: undefined }));
    await setAppointmentStatus(A1, "atender");
    await getAppointment(A1);
    await listAppointments({ doctorId: D1 });
    await updateAppointmentDetails(A1, { notes: "n", tenant_id: B } as never);
    await searchContacts("ana");
    await getContactNames([C1]);
    await getLinkCodes([C1]);
    await getFreeSlots(D1, "2030-01-07");
    await getRescheduleSlots(A1, "2030-01-07");
    await rescheduleAppointment(A1, "2030-01-07T12:40:00.000Z");
    await deleteAppointment(A1);
    assertAllScoped(requests, A);
    expect(new Set(state.dbIds)).toEqual(new Set([A]));
    for (const r of requests.filter((x) => x.method === "POST" || x.method === "PATCH")) expect(JSON.stringify(r.body)).not.toContain(B);
  });

  test("turno/médico/contacto de B (no existen en A): sin escrituras y sin datos", async () => {
    exists = false;
    expect(await setAppointmentStatus(A1, "atender")).toEqual({ ok: false, error: "no_encontrado" });
    expect(await getAppointment(A1)).toBeNull();
    expect(await updateAppointmentDetails(A1, { notes: "x" })).toEqual({ ok: false, error: "no_encontrado" });
    expect(await getRescheduleSlots(A1, "2030-01-07")).toEqual({ ok: false, error: "no_encontrado" });
    expect(await rescheduleAppointment(A1, FUTURE)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await deleteAppointment(A1)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await bookAppointment(input({ startsAt: FUTURE }))).toEqual({ ok: false, error: "medico_no_encontrado" });
    expect(await getDoctorAgenda(D1, { from: "2030-01-07", to: "2030-01-07" })).toEqual({ slots: [], appointments: [] });
    expect(await getContactNames([C1])).toEqual({});
    expect(await getLinkCodes([C1])).toEqual({});
    expect(requests.filter((r) => r.method === "POST")).toEqual([]);
    // el único PATCH es el de updateAppointmentDetails: acotado a A (tenant_id=eq.A) y sin efecto sobre filas de B
    expect(requests.filter((r) => r.method === "PATCH")).toHaveLength(1);
    assertAllScoped(requests, A);
  });

  test("bookAppointment con contacto, lead o socio de B -> no_encontrado y no inserta", async () => {
    const f = fakeRestTenantDb(A, (table) => (table === "doctors" ? [{ id: D1, active: true, fee_amount: 1 }] : []));
    state.fake = f.db;
    const L = "77777777-7777-4777-8777-777777777771";
    expect(await bookAppointment(input({ startsAt: FUTURE, contact: { contactId: C2 } }))).toEqual({ ok: false, error: "no_encontrado" });
    expect(await bookAppointment(input({ startsAt: FUTURE, leadId: L }))).toEqual({ ok: false, error: "no_encontrado" });
    expect(await bookAppointment(input({ startsAt: FUTURE, memberId: L }))).toEqual({ ok: false, error: "no_encontrado" });
    expect(f.requests.filter((r) => r.method === "POST")).toEqual([]);
    assertAllScoped(f.requests, A);
  });

  test("ids que no son uuid -> sin consultar", async () => {
    expect(await deleteAppointment("../x")).toEqual({ ok: false, error: "no_encontrado" });
    expect(await getAppointment(`${B}/x`)).toBeNull();
    expect(await setAppointmentStatus("x", "atender")).toEqual({ ok: false, error: "no_encontrado" });
    expect(await getContactNames(["x"])).toEqual({});
    expect(requests).toEqual([]);
  });
});
