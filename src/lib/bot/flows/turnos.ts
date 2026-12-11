import type { Channel } from "@/lib/meta/types";
import { BOOKING_SUCCESS, bookingErrorMessage } from "@/lib/publico/booking-messages";
import { slotDurationMin } from "@/lib/publico/booking-slots";
import type { BookInput, PublicDoctor } from "@/lib/turnos/public-booking";
import type { Slot } from "@/lib/turnos/slots";
import { COPY } from "../copy";
import type { BotStateId, TurnoStepId } from "../flow.types";
import { optionIds, type OutMessage } from "../out-message";
import {
  ASOC_MAX_INVALID, MAX_RETRIES, toHandoff as baseHandoff, toMenu, type BotEvent, type BotOutcome, type BotSession,
} from "../state-machine";
import { parseDni, parseEmail, parseNombreCompleto, parseTelefono, type Result } from "../validators";

/**
 * Reserva de turno dentro del chat (spec 2026-12-01, botones; Tarea 9).
 * t_medico -> t_dia -> t_hora -> t_nombre -> t_dni -> t_email -> [t_telefono] -> t_confirmar.
 * Las listas se recalculan SIEMPRE desde `deps` (datos frescos): un id que no está en la lista actual
 * (viejo, de otro estado o ya no disponible) re-renderiza el estado sin avanzar ni sumar reintentos.
 * F11: los datos personales (no de salud) del turno viven en `session.answers` y se borran al terminar.
 */

export type TurnoDeps = {
  listDoctors(): Promise<PublicDoctor[]>;
  listDays(doctorId: string): Promise<{ dayKey: string; label: string; count: number }[]>;
  listSlots(doctorId: string, dayKey: string): Promise<Slot[]>;
  book(input: BookInput): Promise<{ ok: boolean; error?: string; leadId?: string; contactId?: string }>;
  tz: string;
};

export type TurnoCtx = { channel: Channel; phone: string | null };

/** Claves de `session.answers` que usa el flujo de turno (se borran tras éxito, límite o cancelación). */
export const TURNO_KEYS = ["doctorId", "dia", "slot", "duracion", "pagina", "t_nombre", "t_dni", "t_email", "t_telefono"] as const;

const MAX_ROWS = 10;
const SLOT_PAGE = 9;
const TITLE_MAX = 24;
const DESC_MAX = 72;
const P = { doc: "doc:", day: "day:", slot: "slot:", more: "more:" } as const;
const CONFIRMAR = "confirmar_turno";
const CANCELAR = "cancelar_turno";

const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const timeFmt = (tz: string) =>
  new Intl.DateTimeFormat("es-AR", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "jueves 10 de diciembre" de una fecha local AAAA-MM-DD. */
function dayLong(dayKey: string): string {
  const s = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(
    new Date(`${dayKey}T12:00:00Z`),
  );
  return s.replace(",", "");
}

const sortSlots = (slots: Slot[]) => [...slots].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
const slotRowId = (s: Slot) => `${P.slot}${s.starts_at}|${slotDurationMin(s)}`;

// ---------------------------------------------------------------- formateadores puros

/** Hasta 10 médicos ordenados por nombre. */
export function buildDoctorList(doctors: PublicDoctor[]): OutMessage {
  const rows = [...doctors]
    .sort((a, b) => a.full_name.localeCompare(b.full_name, "es"))
    .slice(0, MAX_ROWS)
    .map((d) => ({
      id: `${P.doc}${d.id}`,
      title: clip(d.full_name, TITLE_MAX),
      ...(d.especialidad ? { description: clip(d.especialidad, DESC_MAX) } : {}),
    }));
  return { body: COPY.turno.medico.body, list: { cta: COPY.turno.medico.cta, rows } };
}

export function buildDayList(days: { dayKey: string; label: string; count: number }[]): OutMessage {
  const rows = days.slice(0, MAX_ROWS).map((d) => ({
    id: `${P.day}${d.dayKey}`,
    title: clip(d.label, TITLE_MAX),
    description: clip(`${d.count} ${d.count === 1 ? "horario" : "horarios"}`, DESC_MAX),
  }));
  return { body: COPY.turno.dia.body, list: { cta: COPY.turno.dia.cta, rows } };
}

/** Página de horarios desde `offset`: si quedan más de 10, 9 filas + `more:<offset+9>`. */
export function buildSlotList(slots: Slot[], offset: number, dayKey: string, tz: string): OutMessage {
  const sorted = sortSlots(slots);
  const start = offset > 0 && offset < sorted.length ? offset : 0;
  const rest = sorted.slice(start);
  const fmt = timeFmt(tz);
  const toRow = (s: Slot) => ({ id: slotRowId(s), title: fmt.format(new Date(s.starts_at)) });
  const rows =
    rest.length > MAX_ROWS
      ? [...rest.slice(0, SLOT_PAGE).map(toRow), { id: `${P.more}${start + SLOT_PAGE}`, title: COPY.turno.hora.more }]
      : rest.map(toRow);
  return { body: COPY.turno.hora.body(dayLong(dayKey)), list: { cta: COPY.turno.hora.cta, rows } };
}

function buildResumen(a: Record<string, string>, doctorName: string, tz: string, phone: string | null): OutMessage {
  const ms = Date.parse(a.slot ?? "");
  const fecha = Number.isFinite(ms)
    ? `${cap(dayLong(localKey(ms, tz)))}, ${timeFmt(tz).format(new Date(ms))} h`
    : "—";
  const R = COPY.turno.resumen;
  const lines = [
    R.titulo,
    "",
    `${R.medico}: ${doctorName}`,
    `${R.fecha}: ${fecha}`,
    `${R.nombre}: ${a.t_nombre ?? "—"}`,
    `${R.dni}: ${a.t_dni ?? "—"}`,
    `${R.email}: ${a.t_email ?? "—"}`,
    ...(phone ? [] : [`${R.telefono}: ${a.t_telefono ?? "—"}`]),
    "",
    R.pie,
  ];
  return {
    body: lines.join("\n"),
    buttons: [
      { id: CONFIRMAR, title: R.confirmar },
      { id: CANCELAR, title: R.cancelar },
    ],
  };
}

function localKey(ms: number, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

// ---------------------------------------------------------------- pasos de datos

type DataStep = "t_nombre" | "t_dni" | "t_email" | "t_telefono";
const DATA_PARSERS: Record<DataStep, (s: string) => Result<string>> = {
  // Un solo campo (la web de reservas también toma el nombre completo): mismas reglas que la asociación.
  t_nombre: (s) => {
    const r = parseNombreCompleto(s);
    return r.ok ? { ok: true, value: `${r.value.nombre} ${r.value.apellido}` } : r;
  },
  t_dni: parseDni,
  t_email: parseEmail,
  t_telefono: parseTelefono,
};
const isDataStep = (s: BotStateId): s is DataStep => Object.hasOwn(DATA_PARSERS, s);

/** Pasos de datos que aplican: el teléfono solo se pide si el canal no lo trae (sin wa_id). */
const dataStepsFor = (ctx: TurnoCtx): DataStep[] =>
  ctx.phone ? ["t_nombre", "t_dni", "t_email"] : ["t_nombre", "t_dni", "t_email", "t_telefono"];

const firstMissing = (a: Record<string, string>, ctx: TurnoCtx): DataStep | undefined =>
  dataStepsFor(ctx).find((st) => !a[st]);

// ---------------------------------------------------------------- vistas (datos frescos)

type ListState = "t_medico" | "t_dia" | "t_hora";
type View =
  | { ok: true; state: TurnoStepId; msg: OutMessage; accept: (id: string) => boolean }
  | { ok: false };

async function viewMedico(deps: TurnoDeps): Promise<View> {
  const doctors = await deps.listDoctors();
  if (!doctors.length) return { ok: false };
  const msg = buildDoctorList(doctors);
  const ids = optionIds(msg);
  return { ok: true, state: "t_medico", msg, accept: (id) => ids.includes(id) };
}

async function viewDia(deps: TurnoDeps, doctorId: string): Promise<View> {
  const days = await deps.listDays(doctorId);
  if (!days.length) return { ok: false };
  const msg = buildDayList(days);
  const ids = optionIds(msg);
  return { ok: true, state: "t_dia", msg, accept: (id) => ids.includes(id) };
}

async function viewHora(deps: TurnoDeps, doctorId: string, dayKey: string, offset: number): Promise<View> {
  const slots = await deps.listSlots(doctorId, dayKey);
  if (!slots.length) return { ok: false };
  const msg = buildSlotList(slots, offset, dayKey, deps.tz);
  const pageIds = optionIds(msg);
  // Cualquier horario del día es válido (aunque sea de otra página); `more:` solo el de la página actual.
  const allSlotIds = new Set(slots.map(slotRowId));
  return {
    ok: true,
    state: "t_hora",
    msg,
    accept: (id) => (id.startsWith(P.slot) ? allSlotIds.has(id) : pageIds.includes(id)),
  };
}

const pagina = (a: Record<string, string>) => {
  const n = Number(a.pagina ?? 0);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

function without(a: Record<string, string>, keys: readonly string[]): Record<string, string> {
  const out = { ...a };
  for (const k of keys) delete out[k];
  return out;
}

const clearTurno = (a: Record<string, string>) => without(a, TURNO_KEYS);

/**
 * Handoff desde un t_*: estado terminal persistido, así que se borran los datos del turno (F11).
 * Envuelve el `toHandoff` compartido sin cambiar el comportamiento de la asociación.
 */
function toHandoff(session: BotSession): BotOutcome {
  return baseHandoff({ ...session, answers: clearTurno(session.answers) });
}

/** Sin médicos: queda en manos del equipo, pero con UN solo mensaje (el contestador), sin el «te atiende una persona». */
function contestador(session: BotSession): BotOutcome {
  const h = toHandoff(session);
  return { ...h, out: [{ body: COPY.turno.sinMedicos }] };
}

function handoffWith(session: BotSession, body: string): BotOutcome {
  const h = toHandoff(session);
  return { ...h, out: [{ body }, ...h.out] };
}

function stay(session: BotSession, out: OutMessage[], patch: Partial<BotSession> = {}): BotOutcome {
  return { session: { ...session, ...patch }, out, effects: [] };
}

function goTo(session: BotSession, state: BotStateId, out: OutMessage[], answers: Record<string, string>): BotOutcome {
  return { session: { ...session, state, retries: 0, answers }, out, effects: [] };
}

/** Lista de días del médico como destino; si no quedan días, deriva. */
async function toDia(session: BotSession, deps: TurnoDeps, answers: Record<string, string>, prefix: OutMessage[] = []): Promise<BotOutcome> {
  const v = await viewDia(deps, answers.doctorId ?? "");
  if (!v.ok) return handoffWith({ ...session, answers }, COPY.turno.sinDias);
  return goTo(session, "t_dia", [...prefix, v.msg], without(answers, ["dia", "slot", "duracion", "pagina"]));
}

/** Vista del estado actual. t_hora sin horarios cae a t_dia (y re-procesa el evento ahí). */
async function currentView(session: BotSession, deps: TurnoDeps): Promise<{ session: BotSession; view: View; note?: OutMessage }> {
  const a = session.answers;
  if (session.state === "t_hora") {
    if (a.doctorId && a.dia) {
      const v = await viewHora(deps, a.doctorId, a.dia, pagina(a));
      if (v.ok) return { session, view: v };
    }
    const s = { ...session, state: "t_dia" as const, answers: without(a, ["dia", "slot", "duracion", "pagina"]) };
    const r = await currentView(s, deps);
    return { ...r, note: { body: COPY.turno.sinHorariosDia } };
  }
  if (session.state === "t_dia" && a.doctorId) {
    return { session, view: await viewDia(deps, a.doctorId) };
  }
  const s = session.state === "t_medico" ? session : { ...session, state: "t_medico" as const };
  return { session: s, view: await viewMedico(deps) };
}

// ---------------------------------------------------------------- render / entrada

/** Mensaje(s) del estado t_* ACTUAL, con datos frescos (F8). */
export async function renderTurnoState(session: BotSession, deps: TurnoDeps, ctx: TurnoCtx): Promise<OutMessage[]> {
  const st = session.state;
  if (isDataStep(st)) return [{ body: COPY.turno.prompts[st] }];
  if (st === "t_confirmar") return [await resumenFor(session.answers, deps, ctx)];
  const { session: s, view, note } = await currentView(session, deps);
  if (!view.ok) return [{ body: s.state === "t_medico" ? COPY.turno.sinMedicos : COPY.turno.sinDias }];
  return note ? [note, view.msg] : [view.msg];
}

/** Entrada al flujo (después del consentimiento): lista de médicos o derivación si no hay. */
export async function startTurno(session: BotSession, deps: TurnoDeps): Promise<BotOutcome> {
  const v = await viewMedico(deps);
  if (!v.ok) return contestador(session);
  return goTo(session, "t_medico", [v.msg], session.answers);
}

async function resumenFor(a: Record<string, string>, deps: TurnoDeps, ctx: TurnoCtx): Promise<OutMessage> {
  const doctors = await deps.listDoctors();
  const name = doctors.find((d) => d.id === a.doctorId)?.full_name ?? "—";
  return buildResumen(a, name, deps.tz, ctx.phone);
}

/** Después de elegir horario: primer dato faltante o, si están todos, el resumen. */
async function afterSlot(session: BotSession, deps: TurnoDeps, ctx: TurnoCtx, answers: Record<string, string>): Promise<BotOutcome> {
  const next = firstMissing(answers, ctx);
  if (next) return goTo(session, next, [{ body: COPY.turno.prompts[next] }], answers);
  return goTo(session, "t_confirmar", [await resumenFor(answers, deps, ctx)], answers);
}

// ---------------------------------------------------------------- avance

export async function advanceTurno(session: BotSession, event: BotEvent, deps: TurnoDeps, ctx: TurnoCtx): Promise<BotOutcome> {
  // Intents globales, igual que en `advance`.
  if (event.kind === "intent" && event.intent === "humano") return toHandoff(session);
  if (event.kind === "intent" && event.intent === "menu") return toMenu(session, ctx.channel);

  const st = session.state;
  if (isDataStep(st)) return dataStep(session, st, event, deps, ctx);
  if (st === "t_confirmar") return confirmar(session, event, deps, ctx);
  return listStep(session, event, deps, ctx);
}

async function listStep(session0: BotSession, event: BotEvent, deps: TurnoDeps, ctx: TurnoCtx): Promise<BotOutcome> {
  const { session, view, note } = await currentView(session0, deps);
  if (!view.ok) return session.state === "t_medico" ? contestador(session) : handoffWith(session, COPY.turno.sinDias);
  const shown = note ? [note, view.msg] : [view.msg];

  let id: string | undefined;
  if (event.kind === "option") {
    // Review Focus 1: id viejo/ajeno o ya no disponible -> re-render sin sumar reintento.
    if (!view.accept(event.optionId)) return stay(session, shown);
    id = event.optionId;
  } else if (event.kind === "text" && /^\d{1,2}$/.test(event.text.trim())) {
    // Número escrito: fila N de la lista actual.
    const rows = view.msg.list?.rows ?? [];
    id = rows[Number(event.text.trim()) - 1]?.id;
  }
  if (!id) {
    const retries = session.retries + 1;
    if (retries >= MAX_RETRIES) return toHandoff({ ...session, retries });
    return stay(session, [...(note ? [note] : []), { body: COPY.turno.noEntendido }, view.msg], { retries });
  }

  const a = session.answers;
  switch (view.state as ListState) {
    case "t_medico":
      return toDia(session, deps, { ...without(a, ["dia", "slot", "duracion", "pagina"]), doctorId: id.slice(P.doc.length) });

    case "t_dia": {
      const dia = id.slice(P.day.length);
      const v = await viewHora(deps, a.doctorId, dia, 0);
      // Carrera: el día se quedó sin horarios entre la lista y el toque.
      if (!v.ok) return toDia(session, deps, a, [{ body: COPY.turno.sinHorariosDia }]);
      return goTo(session, "t_hora", [v.msg], { ...without(a, ["slot", "duracion"]), dia, pagina: "0" });
    }

    case "t_hora": {
      if (id.startsWith(P.more)) {
        const offset = Number(id.slice(P.more.length));
        const v = await viewHora(deps, a.doctorId, a.dia, offset);
        if (!v.ok) return toDia(session, deps, a, [{ body: COPY.turno.sinHorariosDia }]);
        return goTo(session, "t_hora", [v.msg], { ...a, pagina: String(offset) });
      }
      const [iso, dur] = id.slice(P.slot.length).split("|");
      return afterSlot(session, deps, ctx, { ...without(a, ["pagina"]), slot: iso, duracion: dur });
    }
  }
}

function dataStep(session: BotSession, st: DataStep, event: BotEvent, deps: TurnoDeps, ctx: TurnoCtx): Promise<BotOutcome> | BotOutcome {
  const prompt: OutMessage = { body: COPY.turno.prompts[st] };
  // Botón viejo: se vuelve a pedir el dato sin sumar reintento.
  if (event.kind === "option") return stay(session, [prompt]);
  const r = event.kind === "text" ? DATA_PARSERS[st](event.text) : ({ ok: false, error: COPY.noEntendido } as const);
  if (!r.ok) {
    const retries = session.retries + 1;
    if (retries >= ASOC_MAX_INVALID) return toHandoff({ ...session, retries });
    return stay(session, [{ body: r.error }, prompt], { retries });
  }
  // Siguiente dato faltante (en orden) o el resumen.
  return afterSlot(session, deps, ctx, { ...session.answers, [st]: r.value });
}

async function confirmar(session: BotSession, event: BotEvent, deps: TurnoDeps, ctx: TurnoCtx): Promise<BotOutcome> {
  let id: string | undefined;
  if (event.kind === "option") {
    if (event.optionId !== CONFIRMAR && event.optionId !== CANCELAR) {
      return stay(session, [await resumenFor(session.answers, deps, ctx)]);
    }
    id = event.optionId;
  } else if (event.kind === "text") {
    id = ({ "1": CONFIRMAR, "2": CANCELAR } as Record<string, string>)[event.text.trim()];
  }
  if (!id) {
    const retries = session.retries + 1;
    if (retries >= MAX_RETRIES) return toHandoff({ ...session, retries });
    return stay(session, [{ body: COPY.noEntendido }, await resumenFor(session.answers, deps, ctx)], { retries });
  }

  if (id === CANCELAR) {
    const m = toMenu(session, ctx.channel);
    return { ...m, out: [{ body: COPY.turno.cancelado }, ...m.out] };
  }

  const a = session.answers;
  const telefono = ctx.phone ?? a.t_telefono;
  const durationMin = Number(a.duracion);
  if (!a.doctorId || !a.slot || !(durationMin > 0) || !a.t_nombre || !a.t_dni || !a.t_email || !telefono) {
    // Sesión incompleta (no debería pasar): se retoma desde el primer paso que falte.
    if (!a.doctorId) return startTurno(session, deps);
    if (!a.slot || !(durationMin > 0)) return toDia(session, deps, a);
    return afterSlot(session, deps, ctx, a);
  }

  let res: { ok: boolean; error?: string; leadId?: string; contactId?: string };
  try {
    res = await deps.book({
      doctorId: a.doctorId,
      startsAt: a.slot,
      durationMin,
      nombre: a.t_nombre,
      dni: a.t_dni,
      telefono,
      email: a.t_email,
      // Todos los canales del bot (WhatsApp, Instagram, Messenger) reservan con origin "whatsapp" y
      // consentimiento "booking_whatsapp": son los únicos valores no-web que aceptan la DB y BookInput.
      origin: "whatsapp",
      consentKind: "booking_whatsapp",
    });
  } catch (err) {
    // Falla de red/DB: se trata como error genérico (mensaje + derivación), nunca se propaga.
    console.error("advanceTurno: book failed", err);
    res = { ok: false, error: "error" };
  }

  if (res.ok) {
    // El turno ya existe: `committed` hace que el runner guarde `fin` aunque el envío falle (si no,
    // un segundo "Confirmar turno" chocaría con su propio turno).
    return { ...goTo(session, "fin", [{ body: `✅ ${BOOKING_SUCCESS}\n\n${COPY.turno.cierre}` }], clearTurno(a)), committed: true, booked: { leadId: res.leadId, contactId: res.contactId } };
  }
  switch (res.error) {
    case "slot_ocupado": {
      const rest = without(a, ["slot", "duracion", "pagina"]);
      const msg: OutMessage = { body: bookingErrorMessage("slot_ocupado") };
      const v = await viewHora(deps, a.doctorId, a.dia ?? localKey(Date.parse(a.slot), deps.tz), 0);
      if (!v.ok) return toDia(session, deps, rest, [msg]);
      return goTo(session, "t_hora", [msg, v.msg], { ...rest, pagina: "0" });
    }
    case "slot_invalido":
      return toDia(session, deps, a, [{ body: COPY.turno.slotInvalido }]);
    case "limite_turnos":
      return goTo(session, "fin", [{ body: bookingErrorMessage("limite_turnos") }], clearTurno(a));
    default:
      return handoffWith(session, bookingErrorMessage());
  }
}
