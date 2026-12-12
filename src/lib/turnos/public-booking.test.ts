import { beforeEach, describe, expect, test, vi } from "vitest";

type Call = { table: string; op: string; payload?: unknown };
const calls = vi.hoisted(() => [] as Call[]);
const state = vi.hoisted(() => ({
  tables: {} as Record<string, { data?: unknown; count?: number }>,
  apptInsertError: null as unknown,
}));

function makeDb() {
  return {
    from: (table: string) => {
      const call: Call = { table, op: "select" };
      calls.push(call);
      const settle = (single: boolean) => {
        if (call.op === "insert") {
          if (table === "appointments" && state.apptInsertError) return { data: null, error: state.apptInsertError };
          return { data: single ? { id: `${table}-new` } : null, error: null };
        }
        const t = state.tables[table] ?? {};
        return { data: t.data ?? null, count: t.count ?? 0, error: null };
      };
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.insert = (payload?: unknown) => {
        call.op = "insert";
        call.payload = payload;
        return b;
      };
      for (const m of ["eq", "or", "not", "in", "gte", "lte", "lt", "order", "limit"]) b[m] = () => b;
      b.single = async () => settle(true);
      b.maybeSingle = async () => settle(true);
      b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
        Promise.resolve(settle(false)).then(res, rej);
      return b;
    },
  };
}

vi.mock("server-only", () => ({}));

import { assertAllScoped, instrumentedTenantDb } from "@/lib/tenant/testing/instrumented";
import { bookAppointmentCore, listAvailableDays, listBookableDoctors, listSlotsInRange, loadClubTz } from "./public-booking";

const AV = [{ weekday: 1, start_time: "09:00:00", end_time: "10:00:00", slot_minutes: 20 }];
const OK_START = "2099-11-30T12:00:00.000Z"; // lunes 09:00 ART
const input = (over: Record<string, unknown> = {}) => ({
  doctorId: "d1",
  startsAt: OK_START,
  durationMin: 20,
  nombre: "Ana",
  dni: "30111222",
  telefono: "1155550000",
  email: "ana@x.com",
  origin: "whatsapp" as const,
  consentKind: "booking_whatsapp" as const,
  ...over,
});
const writes = (table?: string) => calls.filter((c) => c.op === "insert" && (!table || c.table === table));
const db = () => makeDb() as never;

beforeEach(() => {
  calls.length = 0;
  state.apptInsertError = null;
  state.tables = {
    doctors: { data: { id: "d1", fee_amount: 5000, active: true } },
    doctor_availability: { data: AV },
    contacts: { data: { id: "c1" } },
    appointments: { data: [], count: 0 },
  };
});

describe("bookAppointmentCore", () => {
  test("slot pasado -> slot_invalido sin escrituras", async () => {
    const r = await bookAppointmentCore(db(), input({ startsAt: "2020-01-06T12:00:00.000Z" }));
    expect(r).toEqual({ ok: false, error: "slot_invalido" });
    expect(writes()).toHaveLength(0);
  });

  test("tercer turno activo -> limite_turnos", async () => {
    state.tables.appointments = { data: [], count: 2 };
    const r = await bookAppointmentCore(db(), input());
    expect(r).toEqual({ ok: false, error: "limite_turnos" });
    expect(writes("appointments")).toHaveLength(0);
  });

  test("23P01 -> slot_ocupado", async () => {
    state.apptInsertError = { code: "23P01" };
    const r = await bookAppointmentCore(db(), input());
    expect(r).toEqual({ ok: false, error: "slot_ocupado" });
    expect(writes("leads")).toHaveLength(0);
  });

  test("ok: consent con kind, turno con origin y pendiente_pago, lead", async () => {
    const r = await bookAppointmentCore(db(), input());
    expect(r).toMatchObject({ ok: true, leadId: "leads-new", contactId: "contacts-new" });
    expect((writes("consents")[0].payload as { kind: string }).kind).toBe("booking_whatsapp");
    const a = writes("appointments")[0].payload as Record<string, unknown>;
    expect(a.origin).toBe("whatsapp");
    expect(a.status).toBe("pendiente_pago");
    expect(a.fee_amount).toBe(5000);
    expect(writes("leads")).toHaveLength(1);
    const order = writes().map((c) => c.table);
    expect(order.indexOf("consents")).toBeLessThan(order.indexOf("appointments"));
    expect(order.indexOf("appointments")).toBeLessThan(order.indexOf("leads"));
  });
});

describe("listAvailableDays", () => {
  test("hasta 10 dias ascendentes con label y count", async () => {
    state.tables.doctor_availability = {
      data: [1, 2, 3, 4, 5, 6, 0].map((weekday) => ({ weekday, start_time: "09:00:00", end_time: "10:00:00", slot_minutes: 20 })),
    };
    const now = Date.parse("2026-11-30T12:00:00Z");
    const days = await listAvailableDays(db(), "d1", "America/Argentina/Buenos_Aires", now);
    expect(days).toHaveLength(10);
    expect(days[0].dayKey).toBe("2026-11-30");
    expect(days[0].label).toBe("Lun 30/11");
    expect(days[0].count).toBe(2);
    expect(days.map((d) => d.dayKey)).toEqual([...days.map((d) => d.dayKey)].sort());
  });
});

describe("con el TenantDb de la ONG (getTenantDb)", () => {
  const A = "11111111-1111-4111-8111-111111111111";
  const rangeA = { from: "2099-11-30", to: "2099-12-01" };

  test.each([
    ["listBookableDoctors", (db: never) => listBookableDoctors(db)],
    ["loadClubTz", (db: never) => loadClubTz(db)],
    ["listSlotsInRange", (db: never) => listSlotsInRange(db, "d1", rangeA, "America/Argentina/Buenos_Aires")],
    ["bookAppointmentCore", (db: never) => bookAppointmentCore(db, input())],
  ])("%s: cada consulta lleva tenant_id de la ONG", async (_n, run) => {
    const { db, requests } = instrumentedTenantDb(A);
    await run(db as never);
    assertAllScoped(requests, A);
  });
});
