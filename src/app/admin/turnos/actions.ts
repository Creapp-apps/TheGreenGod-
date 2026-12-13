"use server";

import { revalidatePath } from "next/cache";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { requireAnyPermission, requirePermission } from "@/lib/auth/roles";
import { allowsDoctor, scopeDoctorId } from "@/lib/auth/scope";
import { patientContactIds } from "@/lib/auth/patients";
import { getClubTz } from "@/lib/time/zone";
import { resolveContactId } from "@/lib/socios/contacts";
import { canBookSlot, generateSlots, type Slot } from "@/lib/turnos/slots";
import { isSafeHttpUrl } from "@/lib/turnos/url";
import { getTenantStorage } from "@/lib/tenant/storage";
import { parsePaymentProof, PROOF_BUCKET, proofPath } from "@/lib/turnos/payment-proof";
import { nextApptStatus } from "@/lib/turnos/status";
import { activeAvailability, type ApptEvent, type ApptStatus, type Availability, type TimeOff, type ApptSpan } from "@/lib/turnos/types";

export type AppointmentRow = {
  id: string;
  doctor_id: string;
  contact_id: string;
  lead_id: string | null;
  member_id: string | null;
  starts_at: string;
  ends_at: string;
  status: ApptStatus;
  meeting_url: string | null;
  notes: string | null;
  fee_amount: number | null;
  created_by: string | null;
  origin: "staff" | "web";
  /** Comprobante de pago adjuntado por el paciente al reservar desde la web. */
  payment_proof?: import("@/lib/turnos/payment-proof").PaymentProof | null;
  intake?: import("@/lib/turnos/intake").Intake | null;
  /** Consulta clínica que completó la médica con el asistente por pasos. */
  consultation?: import("@/lib/turnos/consultation").Consultation | null;
};

export type BookInput = {
  doctorId: string;
  startsAt: string;
  durationMin: number;
  contact: { contactId?: string; email?: string; phone?: string; display_name?: string };
  leadId?: string;
  memberId?: string;
  meeting_url?: string;
  notes?: string;
};

const PG_EXCLUSION_VIOLATION = "23P01";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const NOT_FOUND = { ok: false, error: "no_encontrado" } as const;
const DAY_MS = 86_400_000;

/** Alcance del usuario sobre Turnos ("all", su ficha de médico o null) y el cliente de datos de SU ONG (la de la sesión). */
async function turnosCtx() {
  const profile = await requireAnyPermission("turnos.todos", "turnos.propios");
  return { scope: scopeDoctorId(profile, "turnos"), supabase: getTenantDb(profile.tenantId) };
}

type Supa = TenantDb;

/** Carga disponibilidad, time_off y turnos activos del médico en una ventana UTC. */
/** `includeInactive`: trae también cancelados/ausentes (solo para mostrarlos en la agenda; no bloquean horarios). */
async function loadSchedule(
  supabase: Supa,
  doctorId: string,
  fromIso: string,
  toIso: string,
  includeInactive = false,
) {
  const PAGE = 1000; // tope de filas por consulta en PostgREST
  const loadAppts = async () => {
    const rows: unknown[] = [];
    for (let from = 0; ; from += PAGE) {
      let q = supabase.from("appointments").select("*").eq("doctor_id", doctorId);
      if (!includeInactive) q = q.not("status", "in", "(cancelado,ausente)");
      const r = await q
        .gte("starts_at", fromIso)
        .lt("starts_at", toIso)
        .order("starts_at")
        .range(from, from + PAGE - 1);
      if (r.error) return { data: null, error: r.error };
      rows.push(...(r.data ?? []));
      if ((r.data ?? []).length < PAGE) return { data: rows, error: null };
    }
  };
  // Con una migración pendiente (columna inexistente, 42703) se lee como antes: horario semanal, sin romper la agenda.
  const missingColumn = (e: { code?: string } | null | undefined) => e?.code === "42703";
  const loadAv = async () => {
    const r = await supabase.from("doctor_availability").select("weekday,start_time,end_time,slot_minutes,date").eq("doctor_id", doctorId).eq("active", true);
    if (!missingColumn(r.error)) return r;
    return supabase.from("doctor_availability").select("weekday,start_time,end_time,slot_minutes").eq("doctor_id", doctorId).eq("active", true);
  };
  const [av, off, appts, mode] = await Promise.all([
    loadAv(),
    supabase.from("doctor_time_off").select("date,start_time,end_time").eq("doctor_id", doctorId),
    loadAppts(),
    supabase.from("doctors").select("schedule_mode").eq("id", doctorId).maybeSingle(),
  ]);
  const failed = !!(av.error || off.error || appts.error || (mode.error && !missingColumn(mode.error)));
  const norm = (t: string) => t.slice(0, 5); // time pg "09:00:00" -> "09:00"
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
  return { failed, availability, timeOff, appointments: (appts.data ?? []) as AppointmentRow[] };
}

export async function getDoctorAgenda(
  doctorId: string,
  range: { from: string; to: string },
): Promise<{ slots: Slot[]; appointments: AppointmentRow[] }> {
  const { scope, supabase } = await turnosCtx();
  if (!isUuid(doctorId) || !allowsDoctor(scope, doctorId)) return { slots: [], appointments: [] };
  const tz = await getClubTz(supabase);
  // Ventana UTC con margen de 1 día a cada lado (el día local difiere del UTC).
  const fromIso = new Date(Date.parse(`${range.from}T00:00:00Z`) - DAY_MS).toISOString();
  const toIso = new Date(Date.parse(`${range.to}T00:00:00Z`) + 2 * DAY_MS).toISOString();
  const { failed, availability, timeOff, appointments } = await loadSchedule(supabase, doctorId, fromIso, toIso, true);
  if (failed) throw new Error("agenda_error");
  const slots = generateSlots({
    availability,
    timeOff,
    appointments: appointments as ApptSpan[],
    dateRange: range,
    tz,
  });
  return { slots, appointments };
}

export type DoctorTurnCounts = Record<string, { total: number; porVerificar: number }>;

/**
 * Turnos de cada médico en el período visible (sin cancelados ni ausentes), para ver de un vistazo quién tiene turnos.
 * Solo Presidencia/Administración (scope «all»): el Médico solo ve su agenda.
 */
export async function getDoctorTurnCounts(range: { from: string; to: string }): Promise<DoctorTurnCounts> {
  const { scope, supabase } = await turnosCtx();
  if (scope !== "all") return {};
  const fromIso = new Date(Date.parse(`${range.from}T00:00:00Z`) - DAY_MS).toISOString();
  const toIso = new Date(Date.parse(`${range.to}T00:00:00Z`) + 2 * DAY_MS).toISOString();
  const { data } = await supabase.from("appointments").select("doctor_id,status").gte("starts_at", fromIso).lt("starts_at", toIso).not("status", "in", "(cancelado,ausente)");
  const out: DoctorTurnCounts = {};
  for (const r of (data ?? []) as { doctor_id: string; status: string }[]) {
    const c = (out[r.doctor_id] ??= { total: 0, porVerificar: 0 });
    c.total++;
    if (r.status === "pendiente_pago") c.porVerificar++;
  }
  return out;
}

export async function bookAppointment(
  input: BookInput,
): Promise<{ ok: boolean; appointmentId?: string; error?: string }> {
  const profile = await requirePermission("turnos.todos");
  const supabase = getTenantDb(profile.tenantId);
  if (input.meeting_url?.trim() && !isSafeHttpUrl(input.meeting_url)) {
    return { ok: false, error: "url_invalida" };
  }

  const startMs = Date.parse(input.startsAt);
  if (Number.isNaN(startMs) || !Number.isFinite(input.durationMin) || input.durationMin <= 0) {
    return { ok: false, error: "slot_invalido" };
  }
  if (startMs <= Date.now()) return { ok: false, error: "slot_pasado" };

  const { data: doctor } = await supabase
    .from("doctors")
    .select("id,fee_amount,active")
    .eq("id", isUuid(input.doctorId) ? input.doctorId : "")
    .maybeSingle();
  if (!doctor) return { ok: false, error: "medico_no_encontrado" };
  if (!(doctor as { active?: boolean }).active) return { ok: false, error: "medico_inactivo" };

  // Contacto, lead y socio elegidos por el cliente: tienen que ser de la ONG de la sesión.
  for (const [table, ref] of [["contacts", input.contact?.contactId], ["leads", input.leadId], ["members", input.memberId]] as const) {
    if (ref === undefined || ref === null || ref === "") continue;
    const found = isUuid(ref) ? (await supabase.from(table).select("id").eq("id", ref).maybeSingle()).data : null;
    if (!found) return NOT_FOUND;
  }

  const tz = await getClubTz(supabase);
  const sched = await loadSchedule(
    supabase,
    input.doctorId,
    new Date(startMs - DAY_MS).toISOString(),
    new Date(startMs + 2 * DAY_MS).toISOString(),
  );
  if (sched.failed) return { ok: false, error: "agenda_error" };
  const check = canBookSlot({
    startsAt: input.startsAt,
    durationMin: input.durationMin,
    availability: sched.availability,
    timeOff: sched.timeOff,
    appointments: sched.appointments as ApptSpan[],
    tz,
  });
  if (!check.ok) return { ok: false, error: "slot_invalido" };

  let contactId = input.contact.contactId;
  if (!contactId) {
    const r = await resolveContactId(supabase, {
      email: input.contact.email?.trim() || null,
      phone: input.contact.phone?.trim() || null,
      display: input.contact.display_name?.trim() || input.contact.email || input.contact.phone || "Paciente",
    });
    if (r.error || !r.contactId) return { ok: false, error: r.error ?? "contacto_error" };
    contactId = r.contactId;
  }

  const { data, error } = await supabase
    .from("appointments")
    .insert({
      doctor_id: input.doctorId,
      contact_id: contactId,
      lead_id: input.leadId ?? null,
      member_id: input.memberId ?? null,
      starts_at: new Date(startMs).toISOString(),
      ends_at: new Date(startMs + input.durationMin * 60_000).toISOString(),
      status: "pendiente_pago",
      meeting_url: input.meeting_url?.trim() || null,
      notes: input.notes ?? null,
      fee_amount: (doctor as { fee_amount: number | null }).fee_amount ?? null,
      created_by: profile.id,
    })
    .select("id")
    .single();
  if (error || !data) {
    if ((error as { code?: string } | null)?.code === PG_EXCLUSION_VIOLATION) {
      return { ok: false, error: "slot_ocupado" };
    }
    return { ok: false, error: "error" };
  }
  revalidatePath("/admin/turnos");
  revalidatePath(`/admin/medicos/${input.doctorId}`);
  return { ok: true, appointmentId: (data as { id: string }).id };
}

export async function setAppointmentStatus(
  id: string,
  event: ApptEvent,
): Promise<{ ok: boolean; error?: string }> {
  const { scope, supabase } = await turnosCtx();
  if (!isUuid(id)) return NOT_FOUND;

  const { data: cur } = await supabase.from("appointments").select("status,doctor_id").eq("id", id).maybeSingle();
  if (!cur) return NOT_FOUND;
  if (!allowsDoctor(scope, (cur as { doctor_id: string }).doctor_id)) return { ok: false, error: "no_autorizado" };
  let next: ApptStatus;
  try {
    next = nextApptStatus((cur as { status: ApptStatus }).status, event);
  } catch {
    return { ok: false, error: "transicion_invalida" };
  }
  const { error } = await supabase.from("appointments").update({ status: next }).eq("id", id);
  if (error) return { ok: false, error: "error" };
  revalidatePath("/admin/turnos");
  revalidatePath(`/admin/medicos/${(cur as { doctor_id: string }).doctor_id}`);
  return { ok: true };
}

/** Enlace temporal (2 min) al comprobante de pago que adjuntó el paciente. */
export async function getAppointmentProofUrl(id: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const { scope, supabase } = await turnosCtx();
  if (!isUuid(id)) return NOT_FOUND;
  const { data } = await supabase.from("appointments").select("doctor_id,payment_proof").eq("id", id).maybeSingle();
  const row = data as { doctor_id: string; payment_proof: unknown } | null;
  if (!row) return NOT_FOUND;
  if (!allowsDoctor(scope, row.doctor_id)) return { ok: false, error: "no_autorizado" };
  const proof = parsePaymentProof(row.payment_proof);
  if (!proof) return NOT_FOUND;
  try {
    return { ok: true, url: await getTenantStorage(supabase.tenantId).signedUrl(PROOF_BUCKET, proofPath(supabase.tenantId, proof.file), 120) };
  } catch {
    return { ok: false, error: "error_url" };
  }
}

export async function getAppointment(id: string): Promise<AppointmentRow | null> {
  const { scope, supabase } = await turnosCtx();
  if (!isUuid(id)) return null;
  const { data } = await supabase.from("appointments").select("*").eq("id", id).maybeSingle();
  const row = (data as AppointmentRow | null) ?? null;
  return row && allowsDoctor(scope, row.doctor_id) ? row : null;
}

export async function listAppointments(filter?: {
  doctorId?: string;
  status?: ApptStatus;
  from?: string;
  to?: string;
}): Promise<AppointmentRow[]> {
  const { scope, supabase } = await turnosCtx();
  if (scope === null) return [];
  let q = supabase.from("appointments").select("*");
  // Un médico solo ve su agenda, aunque pida otra.
  const doctorId = scope === "all" ? filter?.doctorId : scope;
  if (doctorId) q = q.eq("doctor_id", doctorId);
  if (filter?.status) q = q.eq("status", filter.status);
  if (filter?.from) q = q.gte("starts_at", filter.from);
  if (filter?.to) q = q.lt("starts_at", filter.to);
  const { data } = await q.order("starts_at");
  return (data ?? []) as AppointmentRow[];
}

export async function updateAppointmentDetails(
  id: string,
  patch: { meeting_url?: string | null; notes?: string | null },
): Promise<{ ok: boolean; error?: string }> {
  const { tenantId } = await requirePermission("turnos.todos");
  if (!isUuid(id)) return NOT_FOUND;
  const supabase = getTenantDb(tenantId);
  const clean = (v?: string | null) => (v && v.trim() !== "" ? v.trim() : null);
  const update: Record<string, string | null> = {};
  if (patch.meeting_url !== undefined) {
    const url = clean(patch.meeting_url);
    if (url && !isSafeHttpUrl(url)) return { ok: false, error: "url_invalida" };
    update.meeting_url = url;
  }
  if (patch.notes !== undefined) update.notes = clean(patch.notes);
  const { data, error } = await supabase.from("appointments").update(update as never).eq("id", id).select("id");
  if (error) return { ok: false, error: "error" };
  if (!data || data.length === 0) return { ok: false, error: "no_encontrado" };
  revalidatePath("/admin/turnos");
  return { ok: true };
}

export type ContactHit = {
  id: string;
  display_name: string | null;
  email: string | null;
  phone: string | null;
};

export async function searchContacts(q: string): Promise<ContactHit[]> {
  const { tenantId } = await requirePermission("turnos.todos");
  const supabase = getTenantDb(tenantId);
  const term = q.trim().replace(/[,()%*]/g, " ").trim();
  if (term.length < 2) return [];
  const { data } = await supabase
    .from("contacts")
    .select("id,display_name,email,phone")
    .or(`display_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`)
    .limit(8);
  return (data ?? []) as ContactHit[];
}

export async function getContactNames(ids: string[]): Promise<Record<string, string>> {
  const { scope, supabase } = await turnosCtx();
  if (scope === null) return {};
  ids = Array.isArray(ids) ? ids.filter(isUuid) : [];
  if (ids.length === 0) return {};
  if (scope !== "all") {
    const own = await patientContactIds(supabase, scope);
    ids = ids.filter((id) => own.has(id));
    if (ids.length === 0) return {};
  }
  const { data } = await supabase.from("contacts").select("id,display_name,email,phone").in("id", ids);
  const out: Record<string, string> = {};
  for (const c of (data ?? []) as ContactHit[]) {
    out[c.id] = c.display_name || c.email || c.phone || "Sin nombre";
  }
  return out;
}

/** contact_id -> código de vinculación del expediente activo (solo contactos que lo tienen). */
export async function getLinkCodes(contactIds: string[]): Promise<Record<string, string>> {
  const { scope, supabase } = await turnosCtx(); // dato sensible: solo quien opera turnos
  if (scope === null) return {};
  contactIds = Array.isArray(contactIds) ? contactIds.filter(isUuid) : [];
  if (contactIds.length === 0) return {};
  if (scope !== "all") {
    const own = await patientContactIds(supabase, scope);
    contactIds = contactIds.filter((id) => own.has(id));
    if (contactIds.length === 0) return {};
  }
  const { data } = await supabase
    .from("reprocann_cases")
    .select("contact_id,codigo_vinculacion")
    .in("contact_id", contactIds)
    .not("status", "in", "(vencido,rechazado)");
  const out: Record<string, string> = {};
  for (const r of (data ?? []) as { contact_id: string; codigo_vinculacion: string | null }[]) {
    if (r.codigo_vinculacion) out[r.contact_id] = r.codigo_vinculacion;
  }
  return out;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Horarios libres (futuros) del médico en una fecha, para elegir uno al agendar un turno nuevo. */
export async function getFreeSlots(
  doctorId: string,
  date: string,
): Promise<{ ok: boolean; slots?: Slot[]; error?: string }> {
  await requirePermission("turnos.todos");
  if (!DATE_RE.test(date)) return { ok: false, error: "slot_invalido" };
  try {
    const { slots } = await getDoctorAgenda(doctorId, { from: date, to: date });
    const now = Date.now();
    return { ok: true, slots: slots.filter((s) => Date.parse(s.starts_at) > now) };
  } catch {
    return { ok: false, error: "agenda_error" };
  }
}

/** Horarios libres del médico de un turno en una fecha; el horario del propio turno cuenta como libre. */
export async function getRescheduleSlots(
  id: string,
  date: string,
): Promise<{ ok: boolean; slots?: Slot[]; error?: string }> {
  const { tenantId } = await requirePermission("turnos.todos");
  const supabase = getTenantDb(tenantId);
  if (!DATE_RE.test(date)) return { ok: false, error: "slot_invalido" };
  if (!isUuid(id)) return NOT_FOUND;
  const { data: cur } = await supabase.from("appointments").select("doctor_id").eq("id", id).maybeSingle();
  if (!cur) return NOT_FOUND;
  const doctorId = (cur as { doctor_id: string }).doctor_id;
  const tz = await getClubTz(supabase);
  const fromIso = new Date(Date.parse(`${date}T00:00:00Z`) - DAY_MS).toISOString();
  const toIso = new Date(Date.parse(`${date}T00:00:00Z`) + 2 * DAY_MS).toISOString();
  const sched = await loadSchedule(supabase, doctorId, fromIso, toIso);
  if (sched.failed) return { ok: false, error: "agenda_error" };
  const others = sched.appointments.filter((a) => a.id !== id);
  const now = Date.now();
  const slots = generateSlots({
    availability: sched.availability,
    timeOff: sched.timeOff,
    appointments: others as ApptSpan[],
    dateRange: { from: date, to: date },
    tz,
  }).filter((sl) => Date.parse(sl.starts_at) > now);
  return { ok: true, slots };
}

/** Reprograma un turno activo a otro horario libre del mismo médico (misma duración). */
export async function rescheduleAppointment(
  id: string,
  startsAt: string,
): Promise<{ ok: boolean; error?: string }> {
  const { tenantId } = await requirePermission("turnos.todos");
  if (!isUuid(id)) return NOT_FOUND;
  const supabase = getTenantDb(tenantId);
  const { data: cur } = await supabase
    .from("appointments")
    .select("doctor_id,starts_at,ends_at,status")
    .eq("id", id)
    .maybeSingle();
  if (!cur) return NOT_FOUND;
  const c = cur as { doctor_id: string; starts_at: string; ends_at: string; status: ApptStatus };
  if (c.status !== "pendiente_pago" && c.status !== "confirmado") return { ok: false, error: "transicion_invalida" };
  const startMs = Date.parse(startsAt);
  if (Number.isNaN(startMs)) return { ok: false, error: "slot_invalido" };
  if (startMs <= Date.now()) return { ok: false, error: "slot_pasado" };
  const { data: doc } = await supabase.from("doctors").select("active").eq("id", c.doctor_id).maybeSingle();
  if (!(doc as { active?: boolean } | null)?.active) return { ok: false, error: "medico_inactivo" };
  const durationMin = Math.round((Date.parse(c.ends_at) - Date.parse(c.starts_at)) / 60_000);

  const tz = await getClubTz(supabase);
  const sched = await loadSchedule(
    supabase,
    c.doctor_id,
    new Date(startMs - DAY_MS).toISOString(),
    new Date(startMs + 2 * DAY_MS).toISOString(),
  );
  if (sched.failed) return { ok: false, error: "agenda_error" };
  const check = canBookSlot({
    startsAt: new Date(startMs).toISOString(),
    durationMin,
    availability: sched.availability,
    timeOff: sched.timeOff,
    appointments: sched.appointments.filter((a) => a.id !== id) as ApptSpan[],
    tz,
  });
  if (!check.ok) return { ok: false, error: "slot_invalido" };

  const { data, error } = await supabase
    .from("appointments")
    .update({
      starts_at: new Date(startMs).toISOString(),
      ends_at: new Date(startMs + durationMin * 60_000).toISOString(),
    })
    .eq("id", id)
    .select("id");
  if (error) {
    if ((error as { code?: string }).code === PG_EXCLUSION_VIOLATION) return { ok: false, error: "slot_ocupado" };
    return { ok: false, error: "error" };
  }
  if (!data || data.length === 0) return { ok: false, error: "no_encontrado" };
  revalidatePath("/admin/turnos");
  revalidatePath(`/admin/medicos/${c.doctor_id}`);
  return { ok: true };
}

/** Elimina un turno de la ONG de la sesión. Solo admin. */
export async function deleteAppointment(id: string): Promise<{ ok: boolean; error?: string }> {
  const { tenantId } = await requirePermission("eliminar");
  if (!isUuid(id)) return NOT_FOUND;
  const { data, error } = await getTenantDb(tenantId).from("appointments").delete().eq("id", id).select("id,doctor_id");
  if (error || !data || data.length === 0) {
    console.error("[turnos] deleteAppointment falló", { id, error });
    return { ok: false, error: error ? "error" : "no_encontrado" };
  }
  // Sin revalidatePath("/admin/turnos"): una Server Action que revalida la ruta abierta refresca
  // la página en la misma respuesta y la fila desaparece de golpe. El cliente anima la salida y
  // después hace router.refresh().
  revalidatePath(`/admin/medicos/${(data[0] as { doctor_id: string }).doctor_id}`);
  return { ok: true };
}
