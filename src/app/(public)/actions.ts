"use server";

import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkHoneypot, hashId } from "@/lib/publico/anti-abuso";
import { rateLimit } from "@/lib/publico/rate-limit";
import { createHash } from "node:crypto";
import { asociacionDatosSchema, asociacionSchema, leadFormSchema, publicBookingSchema } from "@/lib/publico/schemas";
import { ORG_SETTINGS_KEY, parseOrg } from "@/lib/org/settings";
import { buildDeclaracionJurada, djPlainText, type DjDocument, type DjPatient } from "@/lib/asociacion/declaracion-jurada";
import { getClubTz } from "@/lib/time/zone";
import { resolveContactId } from "@/lib/socios/contacts";
import { canBookSlot, generateSlots, type Slot } from "@/lib/turnos/slots";
import type { Availability, TimeOff, ApptSpan } from "@/lib/turnos/types";

const PG_EXCLUSION_VIOLATION = "23P01";
const DAY_MS = 86_400_000;
const MAX_WINDOW_DAYS = 45;
const MAX_ACTIVE_APPTS = 2;

type PublicDoctor = {
  id: string;
  full_name: string;
  especialidad: string | null;
  avatar_url: string | null;
  matricula: string | null;
  refeps: string | null;
};

export async function getPublicDoctors(): Promise<PublicDoctor[]> {
  const db = createAdminClient();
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

/** Doctores + zona horaria para el toast de reserva (cliente). */
export async function getPublicBookingSetup(): Promise<{ doctors: PublicDoctor[]; tz: string }> {
  const [doctors, tz] = await Promise.all([getPublicDoctors(), getClubTz()]);
  return { doctors, tz };
}

function localDate(ms: number, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

async function loadSchedule(db: ReturnType<typeof createAdminClient>, doctorId: string, fromIso: string, toIso: string) {
  const [av, off, appts] = await Promise.all([
    db
      .from("doctor_availability")
      .select("weekday,start_time,end_time,slot_minutes")
      .eq("doctor_id", doctorId)
      .eq("active", true),
    db.from("doctor_time_off").select("date,start_time,end_time").eq("doctor_id", doctorId),
    db
      .from("appointments")
      .select("starts_at,ends_at,status")
      .eq("doctor_id", doctorId)
      .not("status", "in", "(cancelado,ausente)")
      .gte("starts_at", fromIso)
      .lt("starts_at", toIso)
      .order("starts_at"),
  ]);
  const norm = (t: string) => t.slice(0, 5);
  const availability = ((av.data ?? []) as Availability[]).map((a) => ({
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
    failed: !!(av.error || off.error || appts.error),
    availability,
    timeOff,
    appointments: (appts.data ?? []) as ApptSpan[],
  };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function getPublicAvailability(
  doctorId: string,
  range: { from: string; to: string },
): Promise<Slot[]> {
  if (!DATE_RE.test(range?.from ?? "") || !DATE_RE.test(range?.to ?? "")) return [];
  const db = createAdminClient();
  const tz = await getClubTz();
  const today = localDate(Date.now(), tz);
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
  const now = Date.now();
  return generateSlots({
    availability: sched.availability,
    timeOff: sched.timeOff,
    appointments: sched.appointments,
    dateRange: { from, to },
    tz,
  })
    .filter((s) => Date.parse(s.starts_at) > now)
    .map((s) => ({ starts_at: s.starts_at, ends_at: s.ends_at }));
}

/**
 * x-forwarded-for es confiable en Vercel (lo setea la plataforma) pero es
 * spoofeable en otros entornos; por eso se prefiere x-real-ip / x-vercel-forwarded-for
 * si están presentes (los pone la plataforma).
 */
async function clientIpHash(): Promise<string | null> {
  const h = await headers();
  const raw =
    h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip")?.trim() ||
    h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return raw ? hashId(raw) : null;
}

export async function submitLead(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const raw = (input ?? {}) as { website?: string | null };
  if (checkHoneypot(raw.website)) return { ok: true };
  const parsed = leadFormSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "datos_invalidos" };
  const v = parsed.data;

  const ident = (v.telefono || v.email || "").toLowerCase();
  if (await rateLimit("lead", await clientIpHash(), ident ? hashId(ident) : null)) {
    return { ok: false, error: "demasiados_intentos" };
  }

  const db = createAdminClient();
  const c = await resolveContactId(db, {
    email: v.email ?? null,
    phone: v.telefono ?? null,
    display: v.nombre,
  });
  if (c.error || !c.contactId) return { ok: false, error: "error" };
  const { error: ce } = await db.from("consents").insert({
    contact_id: c.contactId,
    kind: "lead_web",
    accepted_at: new Date().toISOString(),
  });
  if (ce) return { ok: false, error: "error" };
  const { error: le } = await db
    .from("leads")
    .insert({ contact_id: c.contactId, channel_source: "web", notes: v.mensaje ?? null })
    .select("id")
    .single();
  if (le) return { ok: false, error: "error" };
  return { ok: true };
}

async function loadOrg(db: ReturnType<typeof createAdminClient>) {
  const { data } = await db.from("business_settings").select("value").eq("key", ORG_SETTINGS_KEY).maybeSingle();
  return parseOrg((data as { value?: unknown } | null)?.value);
}

const toPatient = (v: {
  nombre: string; apellido: string; dni: string; domicilio: string; localidad: string;
  provincia: string; medico_tratante: string; medico_matricula: string; diagnostico: string;
}): DjPatient => ({
  nombre: v.nombre, apellido: v.apellido, dni: v.dni, domicilio: v.domicilio, localidad: v.localidad,
  provincia: v.provincia, medico_tratante: v.medico_tratante, medico_matricula: v.medico_matricula,
  diagnostico: v.diagnostico,
});

// Paso 2 del formulario de asociación: arma la declaración jurada con los datos
// cargados + los de la ONG (Ajustes) para mostrarla antes de firmar. No escribe nada.
export async function previewDeclaracion(
  input: unknown,
): Promise<{ ok: true; doc: DjDocument } | { ok: false; error: string }> {
  const parsed = asociacionDatosSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "datos_invalidos" };
  const built = buildDeclaracionJurada(toPatient(parsed.data), await loadOrg(createAdminClient()), new Date());
  if (!built.ok) {
    console.error("[asociacion] DJ no disponible: completar razón social y CUIT en /admin/ajustes");
    return { ok: false, error: "documento_no_disponible" };
  }
  return { ok: true, doc: built.doc };
}

// Camino A: solicitud de asociación (socio con REPROCANN activo). Crea un lead
// con channel_source='asociacion', los campos REPROCANN y la declaración jurada
// firmada a mano (texto exacto + firma + hash como evidencia). No crea socio ni notifica.
export async function submitAsociacion(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const raw = (input ?? {}) as { website?: string | null };
  if (checkHoneypot(raw.website)) return { ok: true };
  const parsed = asociacionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "datos_invalidos" };
  const v = parsed.data;

  const ident = (v.telefono || v.email || "").toLowerCase();
  if (await rateLimit("asociacion", await clientIpHash(), ident ? hashId(ident) : null)) {
    return { ok: false, error: "demasiados_intentos" };
  }

  const db = createAdminClient();

  // El texto firmado se vuelve a armar en el servidor: es lo que queda como evidencia.
  const signedAt = new Date();
  const built = buildDeclaracionJurada(toPatient(v), await loadOrg(db), signedAt);
  if (!built.ok) {
    console.error("[asociacion] DJ no disponible: completar razón social y CUIT en /admin/ajustes");
    return { ok: false, error: "documento_no_disponible" };
  }
  const texto = djPlainText(built.doc);

  const c = await resolveContactId(db, {
    email: v.email ?? null,
    phone: v.telefono ?? null,
    display: `${v.nombre} ${v.apellido}`,
  });
  if (c.error || !c.contactId) return { ok: false, error: "error" };
  const { error: ce } = await db.from("consents").insert({
    contact_id: c.contactId,
    kind: "asociacion_web",
    accepted_at: signedAt.toISOString(),
  });
  if (ce) return { ok: false, error: "error" };
  const { error: le } = await db
    .from("leads")
    .insert({
      contact_id: c.contactId,
      channel_source: "asociacion",
      codigo_vinculacion: v.codigo_vinculacion,
      numero_tramite: v.numero_tramite,
      dni: v.dni,
      edad: v.edad,
      domicilio: v.domicilio,
      localidad: v.localidad,
      provincia: v.provincia,
      medico_tratante: v.medico_tratante,
      medico_matricula: v.medico_matricula,
      diagnostico: v.diagnostico,
      dj_firma: v.firma,
      dj_firmada_at: signedAt.toISOString(),
      dj_version: built.doc.version,
      dj_texto: texto,
      dj_hash: createHash("sha256").update(texto).update(v.firma).digest("hex"),
    })
    .select("id")
    .single();
  if (le) return { ok: false, error: "error" };
  return { ok: true };
}

export async function publicBookAppointment(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const raw = (input ?? {}) as { website?: string | null };
  if (checkHoneypot(raw.website)) return { ok: true };
  const parsed = publicBookingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "datos_invalidos" };
  const v = parsed.data;

  const startMs = Date.parse(v.startsAt);
  if (Number.isNaN(startMs) || startMs <= Date.now()) return { ok: false, error: "slot_invalido" };

  const phone = v.telefono.trim();
  const email = v.email.trim().toLowerCase();
  if (await rateLimit("booking", await clientIpHash(), hashId(phone))) {
    return { ok: false, error: "demasiados_intentos" };
  }

  const db = createAdminClient();

  const { data: doctor } = await db
    .from("doctors")
    .select("id,fee_amount,active")
    .eq("id", v.doctorId)
    .single();
  if (!doctor || !(doctor as { active?: boolean }).active) return { ok: false, error: "slot_invalido" };

  const tz = await getClubTz();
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
    kind: "booking_web",
    accepted_at: new Date().toISOString(),
  });
  if (ce) return { ok: false, error: "error" };

  const notes = `DNI: ${v.dni.trim()}`;
  const { error } = await db
    .from("appointments")
    .insert({
      doctor_id: v.doctorId,
      contact_id: c.contactId,
      starts_at: new Date(startMs).toISOString(),
      ends_at: new Date(startMs + v.durationMin * 60_000).toISOString(),
      status: "pendiente_pago",
      origin: "web",
      notes,
      fee_amount: (doctor as { fee_amount: number | null }).fee_amount ?? null,
    })
    .select("id")
    .single();
  if (error) {
    return { ok: false, error: (error as { code?: string }).code === PG_EXCLUSION_VIOLATION ? "slot_ocupado" : "error" };
  }

  // Lead DESPUÉS del turno (un 23P01 no deja lead huérfano). appointments.lead_id queda
  // null a propósito: el turno ya existe y es el dato crítico; si el lead falla se loguea.
  const { error: le } = await db
    .from("leads")
    .insert({ contact_id: c.contactId, channel_source: "web", notes })
    .select("id")
    .single();
  if (le) console.error("publicBookAppointment: lead insert failed", le);
  return { ok: true };
}
