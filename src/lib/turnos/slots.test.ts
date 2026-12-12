import { describe, it, expect } from "vitest";
import { generateSlots, canBookSlot } from "./slots";
import { activeAvailability, type Availability, type TimeOff, type ApptSpan } from "./types";

const TZ = "America/Argentina/Buenos_Aires"; // UTC-3 fijo
// 2026-03-02 es lunes (weekday 1)
const mon: Availability = { weekday: 1, start_time: "09:00", end_time: "10:00", slot_minutes: 20 };
const range = { from: "2026-03-02", to: "2026-03-02" };
const base = { availability: [mon], timeOff: [] as TimeOff[], appointments: [] as ApptSpan[], dateRange: range, tz: TZ };

describe("generateSlots", () => {
  it("corta un bloque en slots con UTC correcto", () => {
    const s = generateSlots(base);
    expect(s.map((x) => x.starts_at)).toEqual([
      "2026-03-02T12:00:00.000Z",
      "2026-03-02T12:20:00.000Z",
      "2026-03-02T12:40:00.000Z",
    ]);
    expect(s[2].ends_at).toBe("2026-03-02T13:00:00.000Z");
  });

  it("turno activo quita el slot; cancelado no", () => {
    const appt = (status: ApptSpan["status"]): ApptSpan => ({
      starts_at: "2026-03-02T12:20:00.000Z",
      ends_at: "2026-03-02T12:40:00.000Z",
      status,
    });
    expect(generateSlots({ ...base, appointments: [appt("confirmado")] })).toHaveLength(2);
    expect(generateSlots({ ...base, appointments: [appt("cancelado")] })).toHaveLength(3);
    expect(generateSlots({ ...base, appointments: [appt("ausente")] })).toHaveLength(3);
  });

  it("time_off de día completo y de franja", () => {
    expect(
      generateSlots({ ...base, timeOff: [{ date: "2026-03-02", start_time: null, end_time: null }] }),
    ).toHaveLength(0);
    const s = generateSlots({ ...base, timeOff: [{ date: "2026-03-02", start_time: "09:10", end_time: "09:30" }] });
    expect(s.map((x) => x.starts_at)).toEqual(["2026-03-02T12:40:00.000Z"]);
    // half-open: franja que termina justo al inicio de un slot no lo quita
    const t = generateSlots({ ...base, timeOff: [{ date: "2026-03-02", start_time: "09:00", end_time: "09:20" }] });
    expect(t).toHaveLength(2);
  });

  it("time_off de otro día no afecta", () => {
    expect(
      generateSlots({ ...base, timeOff: [{ date: "2026-03-03", start_time: null, end_time: null }] }),
    ).toHaveLength(3);
  });

  it("borde 00:00 local cae en el día local correcto", () => {
    const av: Availability = { weekday: 1, start_time: "00:00", end_time: "00:30", slot_minutes: 30 };
    const s = generateSlots({ ...base, availability: [av] });
    expect(s).toEqual([{ starts_at: "2026-03-02T03:00:00.000Z", ends_at: "2026-03-02T03:30:00.000Z" }]);
    // día completo de time_off cerca de medianoche local
    expect(
      generateSlots({ ...base, availability: [av], timeOff: [{ date: "2026-03-02", start_time: null, end_time: null }] }),
    ).toHaveLength(0);
  });

  it("entrada inválida => 0 slots, sin colgarse", () => {
    for (const bad of [
      { ...mon, end_time: "09:00" },
      { ...mon, end_time: "08:00" },
      { ...mon, slot_minutes: 0 },
      { ...mon, slot_minutes: -5 },
    ]) {
      expect(generateSlots({ ...base, availability: [bad] })).toEqual([]);
    }
  });

  it("slot_minutes no entero => 0 slots, sin throw", () => {
    expect(() => generateSlots({ ...base, availability: [{ ...mon, slot_minutes: 7.5 }] })).not.toThrow();
    expect(generateSlots({ ...base, availability: [{ ...mon, slot_minutes: 7.5 }] })).toEqual([]);
  });

  it("bloques solapados no duplican slots", () => {
    const s = generateSlots({ ...base, availability: [mon, { ...mon, start_time: "09:20", end_time: "10:00" }] });
    expect(s.map((x) => x.starts_at)).toEqual([
      "2026-03-02T12:00:00.000Z",
      "2026-03-02T12:20:00.000Z",
      "2026-03-02T12:40:00.000Z",
    ]);
  });

  it("slot de tarde (22:00 local = 01:00Z del día siguiente) cae en el día local", () => {
    const av: Availability = { weekday: 1, start_time: "22:00", end_time: "22:30", slot_minutes: 30 };
    const s = generateSlots({ ...base, availability: [av] });
    expect(s).toEqual([{ starts_at: "2026-03-03T01:00:00.000Z", ends_at: "2026-03-03T01:30:00.000Z" }]);
    // time_off del día local 02 lo quita; el del 03 no
    expect(generateSlots({ ...base, availability: [av], timeOff: [{ date: "2026-03-02", start_time: null, end_time: null }] })).toHaveLength(0);
    expect(generateSlots({ ...base, availability: [av], timeOff: [{ date: "2026-03-03", start_time: null, end_time: null }] })).toHaveLength(1);
    // canBookSlot deriva el día local (lunes), no el día UTC (martes)
    expect(canBookSlot({ availability: [av], timeOff: [], appointments: [], tz: TZ, startsAt: "2026-03-03T01:00:00.000Z", durationMin: 30 }).ok).toBe(true);
  });

  it("rango multi-día, ordenado, respeta weekday", () => {
    const s = generateSlots({ ...base, dateRange: { from: "2026-03-01", to: "2026-03-09" } });
    expect(s).toHaveLength(6); // dos lunes
    expect(s.map((x) => x.starts_at)).toEqual([...s.map((x) => x.starts_at)].sort());
  });

  it("acepta HH:MM:SS", () => {
    const av = { ...mon, start_time: "09:00:00", end_time: "10:00:00" };
    expect(generateSlots({ ...base, availability: [av] })).toHaveLength(3);
  });
});

describe("canBookSlot", () => {
  const p = { availability: [mon], timeOff: [] as TimeOff[], appointments: [] as ApptSpan[], tz: TZ };
  it("slot válido y libre", () => {
    expect(canBookSlot({ ...p, startsAt: "2026-03-02T12:20:00.000Z", durationMin: 20 }).ok).toBe(true);
  });
  it("fuera de grilla / fuera de agenda / duración errónea", () => {
    expect(canBookSlot({ ...p, startsAt: "2026-03-02T12:10:00.000Z", durationMin: 20 }).ok).toBe(false);
    expect(canBookSlot({ ...p, startsAt: "2026-03-02T14:00:00.000Z", durationMin: 20 }).ok).toBe(false);
    expect(canBookSlot({ ...p, startsAt: "2026-03-02T12:20:00.000Z", durationMin: 40 }).ok).toBe(false);
  });
  it("en time_off o solapado", () => {
    const r = canBookSlot({
      ...p,
      timeOff: [{ date: "2026-03-02", start_time: null, end_time: null }],
      startsAt: "2026-03-02T12:20:00.000Z",
      durationMin: 20,
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toBeTruthy();
    const r2 = canBookSlot({
      ...p,
      appointments: [{ starts_at: "2026-03-02T12:20:00.000Z", ends_at: "2026-03-02T12:40:00.000Z", status: "pendiente_pago" }],
      startsAt: "2026-03-02T12:20:00.000Z",
      durationMin: 20,
    });
    expect(r2.ok).toBe(false);
  });
  it("startsAt inválido", () => {
    expect(canBookSlot({ ...p, startsAt: "nope", durationMin: 20 }).ok).toBe(false);
  });
});

describe("agenda a medida (rangos por fecha)", () => {
  const custom: Availability = { weekday: 1, date: "2026-03-02", start_time: "15:00", end_time: "15:40", slot_minutes: 20 };
  it("un día con rangos propios pisa el horario semanal", () => {
    const s = generateSlots({ ...base, availability: [mon, custom] });
    expect(s.map((x) => x.starts_at)).toEqual(["2026-03-02T18:00:00.000Z", "2026-03-02T18:20:00.000Z"]);
  });
  it("el rango de un día no afecta a otras fechas ni se repite cada semana", () => {
    const s = generateSlots({ ...base, availability: [mon, custom], dateRange: { from: "2026-03-09", to: "2026-03-09" } });
    expect(s.map((x) => x.starts_at)).toEqual(["2026-03-09T12:00:00.000Z", "2026-03-09T12:20:00.000Z", "2026-03-09T12:40:00.000Z"]);
  });
  it("un día suelto sin horario semanal también ofrece turnos", () => {
    const s = generateSlots({ ...base, availability: [custom] });
    expect(s).toHaveLength(2);
  });
});

describe("modo de agenda (semanal o mensual, excluyentes)", () => {
  const rows: Availability[] = [mon, { weekday: 1, date: "2026-03-09", start_time: "15:00", end_time: "16:00", slot_minutes: 20 }];
  it("modo semanal ignora los días a medida y viceversa", () => {
    expect(activeAvailability(rows, "semanal")).toEqual([mon]);
    expect(activeAvailability(rows, undefined)).toEqual([mon]);
    expect(activeAvailability(rows, "mensual")).toEqual([rows[1]]);
  });
  it("en modo mensual un día sin rangos no tiene turnos", () => {
    expect(generateSlots({ ...base, availability: activeAvailability(rows, "mensual") })).toEqual([]);
  });
});
