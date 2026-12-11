import { describe, expect, test, vi } from "vitest";
import type { Channel } from "@/lib/meta/types";
import { BOOKING_SUCCESS, bookingErrorMessage } from "@/lib/publico/booking-messages";
import type { PublicDoctor } from "@/lib/turnos/public-booking";
import type { Slot } from "@/lib/turnos/slots";
import { COPY } from "../copy";
import type { BotStateId } from "../flow.types";
import type { OutMessage } from "../out-message";
import type { BotEvent, BotOutcome, BotSession } from "../state-machine";
import {
  advanceTurno, buildDayList, buildDoctorList, buildSlotList, renderTurnoState, startTurno, TURNO_KEYS, type TurnoDeps,
} from "./turnos";

const TZ = "America/Argentina/Buenos_Aires";
const DAY = "2026-12-10"; // jueves
const DAY2 = "2026-12-11";
const WA_PHONE = "5491123456789";

const doc = (id: string, full_name: string, especialidad: string | null = "Clínica médica"): PublicDoctor => ({
  id, full_name, especialidad, avatar_url: null, matricula: null, refeps: null,
});
const DOCS = [
  doc("22222222-2222-4222-8222-222222222222", "Dr. Bruno Díaz", "Neurología"),
  doc("11111111-1111-4111-8111-111111111111", "Dra. Ana Gómez", "Clínica médica"),
];
const ANA = DOCS[1];
const BRUNO = DOCS[0];

/** n slots de 20 min desde las 09:00 locales (12:00Z) del día dado. */
function slotsFor(day: string, n: number, startHourUtc = 12): Slot[] {
  const base = Date.parse(`${day}T${String(startHourUtc).padStart(2, "0")}:00:00.000Z`);
  return Array.from({ length: n }, (_, i) => ({
    starts_at: new Date(base + i * 20 * 60_000).toISOString(),
    ends_at: new Date(base + (i + 1) * 20 * 60_000).toISOString(),
  }));
}

type Fake = TurnoDeps & { book: ReturnType<typeof vi.fn>; listSlots: ReturnType<typeof vi.fn> };
function fakeDeps(over: Partial<{ doctors: PublicDoctor[]; slots: Record<string, Slot[]>; book: TurnoDeps["book"] }> = {}): Fake {
  const doctors = over.doctors ?? DOCS;
  const slots = over.slots ?? { [DAY]: slotsFor(DAY, 3), [DAY2]: slotsFor(DAY2, 2) };
  const deps = {
    tz: TZ,
    listDoctors: vi.fn(async () => doctors),
    listDays: vi.fn(async () =>
      Object.entries(slots)
        .filter(([, s]) => s.length > 0)
        .map(([dayKey, s]) => ({ dayKey, label: `Día ${dayKey.slice(8)}/${dayKey.slice(5, 7)}`, count: s.length })),
    ),
    listSlots: vi.fn(async (_doctorId: string, dayKey: string) => slots[dayKey] ?? []),
    book: vi.fn(over.book ?? (async () => ({ ok: true }))),
  };
  return deps as unknown as Fake;
}

const wa = { channel: "whatsapp" as Channel, phone: WA_PHONE };
const ig = { channel: "instagram" as Channel, phone: null };
const sess = (state: BotStateId, answers: Record<string, string> = {}, over: Partial<BotSession> = {}): BotSession => ({
  state, retries: 0, consent: true, answers: { flujo: "turno", ...answers }, ...over,
});
const opt = (optionId: string): BotEvent => ({ kind: "option", optionId });
const text = (t: string): BotEvent => ({ kind: "text", text: t });
const rowIds = (m: OutMessage | undefined) => (m?.list?.rows ?? []).map((r) => r.id);
const lastList = (o: BotOutcome) => [...o.out].reverse().find((m) => m.list);
const slotId = (s: Slot) => `slot:${s.starts_at}|20`;

function checkLimits(m: OutMessage) {
  expect(m.body.length).toBeLessThanOrEqual(1024);
  if (m.list) {
    expect(m.list.cta.length).toBeLessThanOrEqual(20);
    expect(m.list.rows.length).toBeLessThanOrEqual(10);
    for (const r of m.list.rows) {
      expect(r.title.length).toBeLessThanOrEqual(24);
      expect((r.description ?? "").length).toBeLessThanOrEqual(72);
      expect(r.id.length).toBeLessThanOrEqual(200);
    }
  }
  for (const b of m.buttons ?? []) expect(b.title.length).toBeLessThanOrEqual(20);
  expect((m.buttons ?? []).length).toBeLessThanOrEqual(3);
}

describe("turno: camino feliz", () => {
  test("whatsapp: médico -> día -> hora -> nombre -> DNI -> email -> confirmar reserva con el teléfono del wa_id", async () => {
    const deps = fakeDeps();
    let s = sess("t_medico");
    const first = await renderTurnoState(s, deps, wa);
    expect(rowIds(first[0])).toEqual([`doc:${BRUNO.id}`, `doc:${ANA.id}`]);

    const steps: [BotEvent, BotStateId][] = [
      [opt(`doc:${ANA.id}`), "t_dia"],
      [opt(`day:${DAY}`), "t_hora"],
      [opt(slotId(slotsFor(DAY, 3)[1])), "t_nombre"],
      [text("Ana Pérez"), "t_dni"],
      [text("30.123.456"), "t_email"],
      [text("Ana@Mail.com"), "t_confirmar"],
    ];
    const visited: BotStateId[] = [];
    let o!: BotOutcome;
    for (const [ev, expected] of steps) {
      o = await advanceTurno(s, ev, deps, wa);
      expect(o.session.state).toBe(expected);
      expect(o.out.length).toBeGreaterThan(0);
      o.out.forEach(checkLimits);
      visited.push(o.session.state);
      s = o.session;
    }
    expect(visited).not.toContain("t_telefono");

    const resumen = o.out[o.out.length - 1];
    expect(resumen.buttons).toEqual([
      { id: "confirmar_turno", title: "Confirmar turno" },
      { id: "cancelar_turno", title: "Cancelar" },
    ]);
    expect(resumen.body).toContain("Dra. Ana Gómez");
    expect(resumen.body).toContain("Ana Pérez");
    expect(resumen.body).toContain("30123456");
    expect(resumen.body).toContain("ana@mail.com");
    expect(resumen.body.toLowerCase()).toContain("jueves 10 de diciembre");
    expect(resumen.body).toContain("09:20");

    o = await advanceTurno(s, opt("confirmar_turno"), deps, wa);
    expect(deps.book).toHaveBeenCalledWith({
      doctorId: ANA.id,
      startsAt: slotsFor(DAY, 3)[1].starts_at,
      durationMin: 20,
      nombre: "Ana Pérez",
      dni: "30123456",
      telefono: WA_PHONE,
      email: "ana@mail.com",
      origin: "whatsapp",
      consentKind: "booking_whatsapp",
    });
    expect(o.session.state).toBe("fin");
    expect(o.out[0].body).toContain(BOOKING_SUCCESS);
    expect(o.committed).toBe(true);
    for (const k of TURNO_KEYS) expect(o.session.answers[k]).toBeUndefined();
  });

  test("t_nombre pide nombre completo: una palabra se rechaza y dos se guardan juntas", async () => {
    const base = { doctorId: ANA.id, dia: DAY, slot: slotsFor(DAY, 3)[0].starts_at, duracion: "20" };
    let o = await advanceTurno(sess("t_nombre", base), text("Ana"), fakeDeps(), wa);
    expect(o.session.state).toBe("t_nombre");
    expect(o.session.retries).toBe(1);
    expect(o.session.answers.t_nombre).toBeUndefined();
    o = await advanceTurno(sess("t_nombre", base), text("  Ana  María Pérez "), fakeDeps(), wa);
    expect(o.session.state).toBe("t_dni");
    expect(o.session.answers.t_nombre).toBe("Ana María Pérez");
  });

  test("canal sin teléfono (instagram) pide t_telefono y lo usa en la reserva", async () => {
    const deps = fakeDeps();
    const slot = slotsFor(DAY, 3)[0];
    let s = sess("t_email", { doctorId: ANA.id, dia: DAY, slot: slot.starts_at, duracion: "20", t_nombre: "Ana Pérez", t_dni: "30123456" });
    let o = await advanceTurno(s, text("ana@mail.com"), deps, ig);
    expect(o.session.state).toBe("t_telefono");
    expect(o.out[0].body).toBe(COPY.turno.prompts.t_telefono);
    s = o.session;
    o = await advanceTurno(s, text("11 2345-6789"), deps, ig);
    expect(o.session.state).toBe("t_confirmar");
    o = await advanceTurno(o.session, opt("confirmar_turno"), deps, ig);
    expect(deps.book).toHaveBeenCalledWith(expect.objectContaining({ telefono: "1123456789", origin: "whatsapp", consentKind: "booking_whatsapp" }));
  });
});

describe("turno: listas", () => {
  test("14 horarios: 9 filas + more:9; more:9 muestra el resto", async () => {
    const all = slotsFor(DAY, 14);
    const deps = fakeDeps({ slots: { [DAY]: all } });
    const o = await advanceTurno(sess("t_dia", { doctorId: ANA.id }), opt(`day:${DAY}`), deps, wa);
    expect(o.session.state).toBe("t_hora");
    const ids = rowIds(lastList(o));
    expect(ids).toHaveLength(10);
    expect(ids.slice(0, 9)).toEqual(all.slice(0, 9).map(slotId));
    expect(ids[9]).toBe("more:9");
    const more = lastList(o)!.list!.rows[9];
    expect(more.title).toBe("Ver más horarios");
    expect(lastList(o)!.list!.rows[0].title).toBe("09:00");

    const o2 = await advanceTurno(o.session, opt("more:9"), deps, wa);
    expect(o2.session.state).toBe("t_hora");
    expect(o2.session.answers.pagina).toBe("9");
    expect(rowIds(lastList(o2))).toEqual(all.slice(9).map(slotId));
    o2.out.forEach(checkLimits);
  });

  test("exactamente 10 horarios: una sola página sin 'more'", () => {
    const m = buildSlotList(slotsFor(DAY, 10), 0, DAY, TZ);
    expect(rowIds(m)).toHaveLength(10);
    expect(rowIds(m).some((id) => id.startsWith("more:"))).toBe(false);
  });

  test("más de 10 médicos: los 10 primeros por nombre; límites de longitud", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      doc(`id-${i}`, `Dr. ${String.fromCharCode(76 - i)} Apellido Larguísimo Compuesto De Verdad`, "Especialidad ".repeat(10)),
    );
    const m = buildDoctorList(many);
    checkLimits(m);
    expect(m.list!.rows).toHaveLength(10);
    const sorted = [...many].sort((a, b) => a.full_name.localeCompare(b.full_name, "es")).slice(0, 10);
    expect(rowIds(m)).toEqual(sorted.map((d) => `doc:${d.id}`));
    expect(m.list!.rows[0].title.endsWith("…")).toBe(true);
  });

  test("días: label de deps y descripción con cantidad", () => {
    const m = buildDayList([{ dayKey: DAY, label: "Jue 10/12", count: 3 }, { dayKey: DAY2, label: "Vie 11/12", count: 1 }]);
    checkLimits(m);
    expect(m.list!.rows).toEqual([
      { id: `day:${DAY}`, title: "Jue 10/12", description: "3 horarios" },
      { id: `day:${DAY2}`, title: "Vie 11/12", description: "1 horario" },
    ]);
  });

  test("número escrito elige la fila N de la lista actual", async () => {
    const deps = fakeDeps();
    const o = await advanceTurno(sess("t_medico"), text("2"), deps, wa);
    expect(o.session.state).toBe("t_dia");
    expect(o.session.answers.doctorId).toBe(ANA.id); // orden por nombre: Bruno, Ana -> "Dr. Bruno" < "Dra. Ana"
  });

  test("texto libre no numérico en lista: no entendido + lista, retries+1; 2 seguidas -> handoff", async () => {
    const deps = fakeDeps();
    const o = await advanceTurno(sess("t_medico"), text("cualquiera"), deps, wa);
    expect(o.session.state).toBe("t_medico");
    expect(o.session.retries).toBe(1);
    expect(o.out[0].body).toContain("no te entendimos");
    expect(rowIds(lastList(o))).toHaveLength(2);
    const o2 = await advanceTurno(o.session, text("99"), deps, wa);
    expect(o2.handoff).toBe(true);
    expect(o2.leadUpdate).toEqual({ status: "handoff" });
  });
});

describe("turno: ids viejos o ajenos", () => {
  test("id de otro estado no avanza ni suma reintento", async () => {
    const deps = fakeDeps();
    const s = sess("t_dia", { doctorId: ANA.id }, { retries: 1 });
    for (const id of [`doc:${ANA.id}`, "acepto", "day:2030-01-01", "more:9", slotId(slotsFor(DAY, 1)[0])]) {
      const o = await advanceTurno(s, opt(id), deps, wa);
      expect(o.session.state).toBe("t_dia");
      expect(o.session.retries).toBe(1);
      expect(rowIds(lastList(o))).toEqual([`day:${DAY}`, `day:${DAY2}`]);
      expect(o.handoff).toBeUndefined();
    }
  });

  test("slot que ya no está en los horarios del día: re-render", async () => {
    const deps = fakeDeps();
    const s = sess("t_hora", { doctorId: ANA.id, dia: DAY, pagina: "0" });
    const o = await advanceTurno(s, opt(`slot:${slotsFor(DAY, 9)[8].starts_at}|20`), deps, wa);
    expect(o.session.state).toBe("t_hora");
    expect(o.session.retries).toBe(0);
    expect(rowIds(lastList(o))).toEqual(slotsFor(DAY, 3).map(slotId));
  });

  test("médico que no está en la lista: re-render", async () => {
    const o = await advanceTurno(sess("t_medico"), opt("doc:otro"), fakeDeps(), wa);
    expect(o.session.state).toBe("t_medico");
    expect(o.session.retries).toBe(0);
  });

  test("botón en un paso de datos: se vuelve a pedir el dato sin sumar reintento", async () => {
    const o = await advanceTurno(sess("t_dni", { doctorId: ANA.id }), opt("confirmar_turno"), fakeDeps(), wa);
    expect(o.session.state).toBe("t_dni");
    expect(o.session.retries).toBe(0);
    expect(o.out).toEqual([{ body: COPY.turno.prompts.t_dni }]);
  });
});

describe("turno: datos inválidos", () => {
  test("DNI inválido: mensaje del validador, retries+1; 3 seguidas -> handoff", async () => {
    const deps = fakeDeps();
    let s = sess("t_dni");
    let o = await advanceTurno(s, text("abc"), deps, wa);
    expect(o.session.retries).toBe(1);
    expect(o.out[0].body).toContain("7 u 8 números");
    s = o.session;
    o = await advanceTurno(s, text("abc"), deps, wa);
    expect(o.session.retries).toBe(2);
    o = await advanceTurno(o.session, text("abc"), deps, wa);
    expect(o.handoff).toBe(true);
    expect(o.leadUpdate).toEqual({ status: "handoff" });
  });
});

describe("turno: resultado de la reserva", () => {
  const ready = (over: Record<string, string> = {}) =>
    sess("t_confirmar", {
      doctorId: ANA.id, dia: DAY, slot: slotsFor(DAY, 3)[0].starts_at, duracion: "20",
      t_nombre: "Ana Pérez", t_dni: "30123456", t_email: "ana@mail.com", ...over,
    });

  test("slot_ocupado -> t_hora con la lista actualizada (Review Focus 3)", async () => {
    const slots: Record<string, Slot[]> = { [DAY]: slotsFor(DAY, 3) };
    const deps = fakeDeps({
      slots,
      book: async () => {
        slots[DAY] = slotsFor(DAY, 3).slice(1); // el 09:00 se ocupó
        return { ok: false, error: "slot_ocupado" };
      },
    });
    const o = await advanceTurno(ready(), opt("confirmar_turno"), deps, wa);
    expect(o.session.state).toBe("t_hora");
    expect(o.out[0].body).toBe(bookingErrorMessage("slot_ocupado"));
    expect(rowIds(lastList(o))).toEqual(slotsFor(DAY, 3).slice(1).map(slotId));
    expect(o.session.answers.slot).toBeUndefined();
    expect(o.session.answers.t_nombre).toBe("Ana Pérez");
    // Eligiendo otro horario se va directo al resumen (los datos ya están).
    const o2 = await advanceTurno(o.session, opt(slotId(slotsFor(DAY, 3)[2])), deps, wa);
    expect(o2.session.state).toBe("t_confirmar");
  });

  test("slot_ocupado sin horarios restantes ese día -> t_dia", async () => {
    const slots: Record<string, Slot[]> = { [DAY]: slotsFor(DAY, 1), [DAY2]: slotsFor(DAY2, 2) };
    const deps = fakeDeps({
      slots,
      book: async () => {
        slots[DAY] = [];
        return { ok: false, error: "slot_ocupado" };
      },
    });
    const o = await advanceTurno(ready(), opt("confirmar_turno"), deps, wa);
    expect(o.session.state).toBe("t_dia");
    expect(rowIds(lastList(o))).toEqual([`day:${DAY2}`]);
  });

  test("slot_invalido -> t_dia con disculpa", async () => {
    const deps = fakeDeps({ book: async () => ({ ok: false, error: "slot_invalido" }) });
    const o = await advanceTurno(ready(), opt("confirmar_turno"), deps, wa);
    expect(o.session.state).toBe("t_dia");
    expect(o.out[0].body).toBe(COPY.turno.slotInvalido);
    expect(o.committed).toBeFalsy();
  });

  test("limite_turnos -> mensaje de límite y fin", async () => {
    const deps = fakeDeps({ book: async () => ({ ok: false, error: "limite_turnos" }) });
    const o = await advanceTurno(ready(), opt("confirmar_turno"), deps, wa);
    expect(o.session.state).toBe("fin");
    expect(o.out[0].body).toBe(bookingErrorMessage("limite_turnos"));
    for (const k of TURNO_KEYS) expect(o.session.answers[k]).toBeUndefined();
  });

  test("otro error -> mensaje genérico y handoff", async () => {
    const deps = fakeDeps({ book: async () => ({ ok: false, error: "error" }) });
    const o = await advanceTurno(ready(), opt("confirmar_turno"), deps, wa);
    expect(o.out[0].body).toBe(bookingErrorMessage());
    expect(o.handoff).toBe(true);
    expect(o.leadUpdate).toEqual({ status: "handoff" });
    expect(o.session.state).toBe("handoff");
  });

  test("cancelar -> menú con bienvenida, datos borrados y consent false", async () => {
    const o = await advanceTurno(ready(), opt("cancelar_turno"), fakeDeps(), wa);
    expect(o.session.state).toBe("menu");
    expect(o.session.consent).toBe(false);
    expect(o.session.answers).toEqual({});
    expect(o.out[o.out.length - 1].body).toBe(COPY.welcome.body);
  });
});

describe("turno: sin disponibilidad y globales", () => {
  test("sin médicos -> derivación (startTurno y advanceTurno)", async () => {
    const deps = fakeDeps({ doctors: [] });
    const st = await startTurno(sess("t_medico"), deps);
    expect(st.handoff).toBe(true);
    expect(st.leadUpdate).toEqual({ status: "handoff" });
    expect(st.out[0].body).toBe(COPY.turno.sinMedicos);
    expect(st.out).toHaveLength(1); // solo el contestador (nombre y teléfono), sin «te atiende una persona»
    expect(st.out[0].body).toMatch(/nombre y un teléfono/);
    const o = await advanceTurno(sess("t_medico"), text("1"), deps, wa);
    expect(o.handoff).toBe(true);
    expect(o.session.state).toBe("handoff");
  });

  test("médico sin días libres -> derivación", async () => {
    const deps = fakeDeps({ slots: {} });
    const o = await advanceTurno(sess("t_medico"), opt(`doc:${ANA.id}`), deps, wa);
    expect(o.handoff).toBe(true);
    expect(o.leadUpdate).toEqual({ status: "handoff" });
    expect(o.out[0].body).toBe(COPY.turno.sinDias);
  });

  test("startTurno con médicos muestra la lista sin cambiar de estado", async () => {
    const st = await startTurno(sess("t_medico"), fakeDeps());
    expect(st.session.state).toBe("t_medico");
    expect(rowIds(lastList(st))).toHaveLength(2);
  });

  test("intents globales menu y humano en estados t_*", async () => {
    const deps = fakeDeps();
    const m = await advanceTurno(sess("t_hora", { doctorId: ANA.id, dia: DAY }), { kind: "intent", intent: "menu" }, deps, wa);
    expect(m.session.state).toBe("menu");
    expect(m.session.answers).toEqual({});
    const h = await advanceTurno(sess("t_email"), { kind: "intent", intent: "humano" }, deps, wa);
    expect(h.session.state).toBe("handoff");
    expect(h.handoff).toBe(true);
  });

  test("renderTurnoState de un paso de datos devuelve su pregunta", async () => {
    expect(await renderTurnoState(sess("t_nombre"), fakeDeps(), wa)).toEqual([{ body: COPY.turno.prompts.t_nombre }]);
  });
});

describe("turno: handoff borra los datos personales (F11)", () => {
  const SECRET = { t_nombre: "Zoe Secreta", t_dni: "39999111", t_email: "zoe@secreto.com", t_telefono: "1199998888" };
  const SLOT_ISO = slotsFor(DAY, 3)[0].starts_at;
  const full = (state: BotStateId, over: Partial<BotSession> = {}) =>
    sess(state, { doctorId: ANA.id, dia: DAY, slot: SLOT_ISO, duracion: "20", pagina: "0", ...SECRET }, over);
  const expectClean = (o: BotOutcome) => {
    expect(o.handoff).toBe(true);
    expect(o.session.state).toBe("handoff");
    const json = JSON.stringify(o.session.answers);
    for (const v of [...Object.values(SECRET), SLOT_ISO, ANA.id, DAY]) expect(json).not.toContain(v);
  };

  test("sin médicos (startTurno y advanceTurno)", async () => {
    const deps = fakeDeps({ doctors: [] });
    expectClean(await startTurno(full("t_medico"), deps));
    expectClean(await advanceTurno(full("t_medico"), text("1"), deps, wa));
  });

  test("médico sin días", async () => {
    expectClean(await advanceTurno(full("t_medico"), opt(`doc:${ANA.id}`), fakeDeps({ slots: {} }), wa));
  });

  test("error genérico de book", async () => {
    expectClean(await advanceTurno(full("t_confirmar"), opt("confirmar_turno"), fakeDeps({ book: async () => ({ ok: false, error: "error" }) }), ig));
  });

  test("reintentos agotados en lista", async () => {
    expectClean(await advanceTurno(full("t_hora", { retries: 1 }), text("nada"), fakeDeps(), wa));
  });

  test("reintentos agotados en confirmar", async () => {
    expectClean(await advanceTurno(full("t_confirmar", { retries: 1 }), text("nada"), fakeDeps(), wa));
  });

  test("3.er dato inválido", async () => {
    expectClean(await advanceTurno(full("t_dni", { retries: 2 }), text("abc"), fakeDeps(), wa));
  });

  test("intent humano", async () => {
    expectClean(await advanceTurno(full("t_email"), { kind: "intent", intent: "humano" }, fakeDeps(), wa));
  });

  test("book que lanza: error genérico + handoff, sin propagar", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const deps = fakeDeps({ book: async () => { throw new Error("network down"); } });
    const o = await advanceTurno(full("t_confirmar"), opt("confirmar_turno"), deps, ig);
    expect(o.out[0].body).toBe(bookingErrorMessage());
    expect(o.leadUpdate).toEqual({ status: "handoff" });
    expectClean(o);
    spy.mockRestore();
  });
});
