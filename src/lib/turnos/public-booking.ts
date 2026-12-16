// Núcleo de reserva compartido por la web (server actions) y el bot de WhatsApp.
// SIN "use server": los server actions son endpoints públicos y esto no debe serlo.
import { notifyPush } from "@/lib/push/send";
import type { TenantDb } from "@/lib/tenant/db";
import { resolveTz } from "@/lib/time/zone";
import { resolveContactId } from "@/lib/socios/contacts";
import { ensureReviewCard } from "@/lib/incorporacion/review-card";
import { refreshContactFromForm } from "@/lib/asociacion/contact-refresh";
import { canBookSlot, generateSlots, type Slot } from "@/lib/turnos/slots";
import { activeAvailability, type Availability, type TimeOff, type ApptSpan } from "@/lib/turnos/types";

// Cliente de datos de UNA ONG (getTenantDb): toda consulta e insert queda acotada a su tenant_id.
type Db = Pick<TenantDb, "from">;

const PG_EXCLUSION_VIOLATION = "23P01";
const DAY_MS = 86_400_000;
export const MAX_WINDOW_DAYS = 45;
export const MAX_ACTIVE_APPTS = 2;
const MAX_DAYS_LISTED = 10;
const WEEKDAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

export type PublicDoctor = {
  id: string;
  full_name: string;
  especialidad: string | null;
  avatar_url: string | null;
  matricula: string | null;
  refeps: string | null;
};

export type BookInput = {
  doctorId: string;
  startsAt: string;
  durationMin: number;
  nombre: string;
  dni: string;
  telefono: string;
  email: string;
  /** Ya normalizado. Obligatorio en la web (lo exige el schema); el bot no lo manda. */
  codigoVinculacion?: string;
  /** Comprobante de pago adjuntado en la web (ya validado). */
  paymentProof?: import("@/lib/turnos/payment-proof").PaymentProof;
  /** Historia clínica ya validada por el servidor. */
  intake?: import("@/lib/turnos/intake").Intake;
  origin: "web" | "whatsapp";
  consentKind: "booking_web" | "booking_whatsapp";
};

export function localDate(ms: number, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

/** TZ del club leída con el cliente recibido (el bot no tiene cookies de sesión). */
export async function loadClubTz(db: Db): Promise<string> {
  const { data: hours } = await db.from("business_settings").select("value").eq("key", "business_hours").maybeSingle();
  return resolveTz((hours as { value?: unknown } | null)?.value);
}

export async function listBookableDoctors(db: Db): Promise<PublicDoctor[]> {
  const { data } = await db
    .from("doctors")
    .select("id,full_name,especialidad,avatar_url,matricula,refeps")
    .eq("active", true)
    .order("full_name");
  return ((data ?? []) as PublicDoctor[]).map((d) => ({
    id: d.id,
    full_name: d.full_name,
    especialidad: d.especialidad,
    avatar_url: d.avatar_url,
    matricula: d.matricula,
    refeps: d.refeps,
  }));
}

const missingColumn = (e: { code?: string } | null | undefined) => e?.code === "42703";

export async function loadSchedule(db: Db, doctorId: string, fromIso: string, toIso: string) {
  // Con una migración pendiente (columna inexistente, 42703) se lee como antes: horario semanal, sin romper la reserva.
  const loadAv = async () => {
    const r = await db.from("doctor_availability").select("weekday,start_time,end_time,slot_minutes,date").eq("doctor_id", doctorId).eq("active", true);
    if (!missingColumn(r.error)) return r;
    return db.from("doctor_availability").select("weekday,start_time,end_time,slot_minutes").eq("doctor_id", doctorId).eq("active", true);
  };
  const [av, off, appts, mode] = await Promise.all([
    loadAv(),
    db.from("doctor_time_off").select("date,start_time,end_time").eq("doctor_id", doctorId),
    db
      .from("appointments")
      .select("starts_at,ends_at,status")
      .eq("doctor_id", doctorId)
      .not("status", "in", "(cancelado,ausente)")
      .gte("starts_at", fromIso)
      .lt("starts_at", toIso)
      .order("starts_at"),
    db.from("doctors").select("schedule_mode").eq("id", doctorId).maybeSingle(),
  ]);
  const norm = (t: string) => t.slice(0, 5);
  const availability = activeAvailability((av.data ?? []) as Availability[], (mode.data as { schedule_mode?: string } | null)?.schedule_mode).map((a) => ({
    ...a,
    start_time: norm(a.start_time),
    end_time: norm(a.end_time),
  }));
  const timeOff = ((off.data ?? []) as TimeOff[]).map((o) => ({
    ...o,
    start_time: o.start_time ? norm(o.start_time) : null,
    end_time: o.end_time ? norm(o.end_time) : null,
  }));
  return {
    failed: !!(av.error || off.error || appts.error || (mode.error && !missingColumn(mode.error))),
    availability,
    timeOff,
    appointments: (appts.data ?? []) as ApptSpan[],
  };
}

/** Horarios libres futuros de un doctor activo entre dos fechas locales (AAAA-MM-DD), con tope de ventana. */
export async function listSlotsInRange(
  db: Db,
  doctorId: string,
  range: { from: string; to: string },
  tz: string,
  nowMs: number = Date.now(),
): Promise<Slot[]> {
  const today = localDate(nowMs, tz);
  const from = range.from > today ? range.from : today;
  const maxTo = new Date(Date.parse(`${from}T00:00:00Z`) + MAX_WINDOW_DAYS * DAY_MS).toISOString().slice(0, 10);
  const to = range.to < maxTo ? range.to : maxTo;
  if (to < from) return [];

  const { data: doctor } = await db.from("doctors").select("id,active").eq("id", doctorId).eq("active", true).single();
  if (!doctor) return [];

  const fromIso = new Date(Date.parse(`${from}T00:00:00Z`) - DAY_MS).toISOString();
  const toIso = new Date(Date.parse(`${to}T00:00:00Z`) + 2 * DAY_MS).toISOString();
  const sched = await loadSchedule(db, doctorId, fromIso, toIso);
  if (sched.failed) return [];
  return generateSlots({
    availability: sched.availability,
    timeOff: sched.timeOff,
    appointments: sched.appointments,
    dateRange: { from, to },
    tz,
  })
    .filter((s) => Date.parse(s.starts_at) > nowMs)
    .map((s) => ({ starts_at: s.starts_at, ends_at: s.ends_at }));
}

export async function listSlotsForDay(db: Db, doctorId: string, dayKey: string, tz: string): Promise<Slot[]> {
  return listSlotsInRange(db, doctorId, { from: dayKey, to: dayKey }, tz);
}

export async function listAvailableDays(
  db: Db,
  doctorId: string,
  tz: string,
  nowMs: number = Date.now(),
): Promise<{ dayKey: string; label: string; count: number }[]> {
  const today = localDate(nowMs, tz);
  const to = new Date(Date.parse(`${today}T00:00:00Z`) + MAX_WINDOW_DAYS * DAY_MS).toISOString().slice(0, 10);
  const slots = await listSlotsInRange(db, doctorId, { from: today, to }, tz, nowMs);
  const counts = new Map<string, number>();
  for (const s of slots) {
    const k = localDate(Date.parse(s.starts_at), tz);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, MAX_DAYS_LISTED)
    .map(([dayKey, count]) => {
      const [, m, d] = dayKey.split("-");
      const wd = WEEKDAYS[new Date(`${dayKey}T12:00:00Z`).getUTCDay()];
      return { dayKey, label: `${wd} ${d}/${m}`, count };
    });
}

export type BookResult = {
  ok: boolean;
  error?: "slot_invalido" | "slot_ocupado" | "limite_turnos" | "error";
  leadId?: string;
  contactId?: string;
  appointmentId?: string;
};

/**
 * Guarda el código en el expediente activo del contacto (o crea uno). Nunca lanza: el turno ya existe.
 * No pisa un código ya cargado: el contacto se resuelve por email o teléfono sin autenticación, así que
 * un tercero podría apuntar al de otra persona; el staff corrige desde Expedientes.
 */
export async function saveLinkCode(
  db: Db,
  p: { contactId: string; doctorId: string; appointmentId: string; code: string },
): Promise<void> {
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data: existing } = await db
        .from("reprocann_cases")
        .select("id,doctor_id,appointment_id,codigo_vinculacion")
        .eq("contact_id", p.contactId)
        .not("status", "in", "(vencido,rechazado)")
        .maybeSingle();
      const cur = existing as {
        id: string;
        doctor_id: string | null;
        appointment_id: string | null;
        codigo_vinculacion: string | null;
      } | null;
      if (cur) {
        if (cur.codigo_vinculacion) return; // ya cargado: no se sobrescribe
        const { error } = await db
          .from("reprocann_cases")
          .update({
            codigo_vinculacion: p.code,
            doctor_id: cur.doctor_id ?? p.doctorId,
            appointment_id: cur.appointment_id ?? p.appointmentId,
          })
          .eq("id", cur.id);
        if (error) console.error("saveLinkCode: update falló", { code: error.code, message: error.message });
        return;
      }
      const { data: created, error } = await db
        .from("reprocann_cases")
        .insert({
          contact_id: p.contactId,
          doctor_id: p.doctorId,
          appointment_id: p.appointmentId,
          status: "vinculacion",
          codigo_vinculacion: p.code,
        })
        .select("id")
        .single();
      if (error) {
        // Carrera con otra reserva del mismo contacto (índice único parcial): reintenta como update.
        if (error.code === "23505" && attempt === 0) continue;
        console.error("saveLinkCode: insert falló", { code: error.code, message: error.message });
        return;
      }
      const caseId = (created as { id?: string } | null)?.id;
      if (caseId) {
        const { error: ee } = await db.from("case_events").insert({
          case_id: caseId,
          type: "cambio_estado",
          from_status: null,
          to_status: "vinculacion",
          message: "Alta desde la reserva web",
        });
        if (ee) console.error("saveLinkCode: evento falló", { code: ee.code, message: ee.message });
      }
      return;
    }
  } catch (e) {
    console.error("saveLinkCode falló", e instanceof Error ? e.message : "error");
  }
}

export async function bookAppointmentCore(
  db: Db,
  v: BookInput,
): Promise<BookResult> {
  const startMs = Date.parse(v.startsAt);
  if (Number.isNaN(startMs) || startMs <= Date.now()) return { ok: false, error: "slot_invalido" };

  const phone = v.telefono.trim();
  const email = v.email.trim().toLowerCase();

  const { data: doctor } = await db
    .from("doctors")
    .select("id,fee_amount,active")
    .eq("id", v.doctorId)
    .single();
  if (!doctor || !(doctor as { active?: boolean }).active) return { ok: false, error: "slot_invalido" };

  const tz = await loadClubTz(db);
  const sched = await loadSchedule(
    db,
    v.doctorId,
    new Date(startMs - DAY_MS).toISOString(),
    new Date(startMs + 2 * DAY_MS).toISOString(),
  );
  if (sched.failed) return { ok: false, error: "error" };
  const check = canBookSlot({
    startsAt: v.startsAt,
    durationMin: v.durationMin,
    availability: sched.availability,
    timeOff: sched.timeOff,
    appointments: sched.appointments,
    tz,
  });
  if (!check.ok) return { ok: false, error: "slot_invalido" };

  const c = await resolveContactId(db, { email, phone, display: v.nombre });
  if (c.error || !c.contactId) return { ok: false, error: "error" };
  if (c.found) await refreshContactFromForm(db, c.contactId, { display: v.nombre, email, phone });

  // Tope por contact_id (matchee por email o teléfono, el mismo contacto siempre cuenta).
  const { count } = await db
    .from("appointments")
    .select("id", { count: "exact", head: true })
    .eq("contact_id", c.contactId)
    .in("status", ["pendiente_pago", "confirmado"]);
  if ((count ?? 0) >= MAX_ACTIVE_APPTS) return { ok: false, error: "limite_turnos" };

  // Consentimiento primero y verificado: es la evidencia legal (Ley 25.326).
  const { error: ce } = await db.from("consents").insert({
    contact_id: c.contactId,
    kind: v.consentKind,
    accepted_at: new Date().toISOString(),
  });
  if (ce) return { ok: false, error: "error" };

  const notes = `DNI: ${v.dni.trim()}`;
  const apptRow = {
    doctor_id: v.doctorId,
    contact_id: c.contactId,
    starts_at: new Date(startMs).toISOString(),
    ends_at: new Date(startMs + v.durationMin * 60_000).toISOString(),
    status: "pendiente_pago",
    origin: v.origin,
    notes,
    fee_amount: (doctor as { fee_amount: number | null }).fee_amount ?? null,
  };
  const insertAppt = (row: object) => db.from("appointments").insert(row as never).select("id").single();
  let { data: appt, error } = await insertAppt({ ...apptRow, ...(v.paymentProof ? { payment_proof: v.paymentProof } : {}), ...(v.intake ? { intake: v.intake } : {}) });
  // Migración del comprobante o de la ficha pendiente (42703): se reserva igual, sin adjuntarlos.
  if (error && (error as { code?: string }).code === "42703" && (v.paymentProof || v.intake)) ({ data: appt, error } = await insertAppt(apptRow));
  if (error) {
    return { ok: false, error: (error as { code?: string }).code === PG_EXCLUSION_VIOLATION ? "slot_ocupado" : "error" };
  }

  const appointmentId = (appt as { id?: string } | null)?.id;
  // Aviso push de turno nuevo (web o bot): al equipo y al médico de ESE turno. Sin datos del paciente.
  const tenantId = (db as Partial<TenantDb>).tenantId;
  if (tenantId) {
    const when = new Intl.DateTimeFormat("es-AR", { timeZone: tz, weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }).format(startMs);
    await notifyPush(tenantId, "turno", { title: "Turno nuevo", body: `Se reservó un turno para ${when}.`, url: "/admin/turnos", tag: `turno-${appointmentId ?? startMs}` }, { doctorId: v.doctorId });
  }
  if (v.codigoVinculacion && appointmentId) {
    await saveLinkCode(db, {
      contactId: c.contactId,
      doctorId: v.doctorId,
      appointmentId,
      code: v.codigoVinculacion,
    });
  }

  // Lead DESPUÉS del turno (un 23P01 no deja lead huérfano). appointments.lead_id queda
  // null a propósito: el turno ya existe y es el dato crítico; si el lead falla se loguea.
  const { data: lead, error: le } = await db
    .from("leads")
    .insert({ contact_id: c.contactId, channel_source: v.origin === "web" ? "web" : "whatsapp", notes: `Solicitud de turno · ${notes}` })
    .select("id")
    .single();
  if (le) console.error("bookAppointmentCore: lead insert failed", le);
  const leadId = le ? undefined : (lead as { id?: string } | null)?.id;
  // La reserva web entra al tablero de Incorporación en «En revisión médica»: desde ahí se ve el comprobante y se confirma el turno.
  // Mejor esfuerzo: el turno ya existe y es lo crítico.
  if (v.origin === "web") {
    try {
      await ensureReviewCard(db, c.contactId);
    } catch (e) {
      console.error("bookAppointmentCore: no se pudo abrir la tarjeta de incorporación", e instanceof Error ? e.message : e);
    }
  }
  return { ok: true, leadId, contactId: c.contactId, appointmentId };
}
