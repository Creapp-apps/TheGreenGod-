"use server";

import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkHoneypot, hashId, isRateLimited } from "@/lib/publico/anti-abuso";
import { leadFormSchema, publicBookingSchema } from "@/lib/publico/schemas";
import { getClubTz } from "@/lib/time/zone";
import { resolveContactId } from "@/lib/socios/contacts";
import { canBookSlot, generateSlots, type Slot } from "@/lib/turnos/slots";
import type { Availability, TimeOff, ApptSpan } from "@/lib/turnos/types";

const PG_EXCLUSION_VIOLATION = "23P01";
const DAY_MS = 86_400_000;
const MAX_WINDOW_DAYS = 45;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const IP_LIMIT = 10;
const IDENTITY_LIMIT = 3;
const MAX_ACTIVE_APPTS = 2;

type PublicDoctor = { id: string; full_name: string; especialidad: string | null };

export async function getPublicDoctors(): Promise<PublicDoctor[]> {
  const db = createAdminClient();
  const { data } = await db
    .from("doctors")
    .select("id,full_name,especialidad")
    .eq("active", true)
    .order("full_name");
  return ((data ?? []) as PublicDoctor[]).map((d) => ({
    id: d.id,
    full_name: d.full_name,
    especialidad: d.especialidad,
  }));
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

async function clientIpHash(): Promise<string | null> {
  const h = await headers();
  const raw = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim();
  return raw ? hashId(raw) : null;
}

/** true = limitado. Si no, registra el intento en public_submissions. */
export async function rateLimit(
  kind: string,
  ipHash: string | null,
  identityHash: string | null,
): Promise<boolean> {
  const db = createAdminClient();
  const since = new Date(Date.now() - RATE_WINDOW_MS).toISOString();
  const count = async (col: "ip_hash" | "identity_hash", val: string) => {
    const { count: n } = await db
      .from("public_submissions")
      .select("id", { count: "exact", head: true })
      .eq("kind", kind)
      .eq(col, val)
      .gte("created_at", since);
    return n ?? 0;
  };
  const [ipN, idN] = await Promise.all([
    ipHash ? count("ip_hash", ipHash) : 0,
    identityHash ? count("identity_hash", identityHash) : 0,
  ]);
  if (isRateLimited(ipN, IP_LIMIT) || isRateLimited(idN, IDENTITY_LIMIT)) return true;
  await db.from("public_submissions").insert({ kind, ip_hash: ipHash, identity_hash: identityHash });
  return false;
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
  const { error: le } = await db
    .from("leads")
    .insert({ contact_id: c.contactId, channel_source: "web", notes: v.mensaje ?? null })
    .select("id")
    .single();
  if (le) return { ok: false, error: "error" };
  await db.from("consents").insert({
    contact_id: c.contactId,
    kind: "lead_web",
    accepted_at: new Date().toISOString(),
  });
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

  // Tope por teléfono: lectura sola (no crea contacto todavía).
  const { data: existing } = await db.from("contacts").select("id").eq("phone", phone).limit(1);
  const existingId = (existing as { id: string }[] | null)?.[0]?.id;
  if (existingId) {
    const { count } = await db
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("contact_id", existingId)
      .in("status", ["pendiente_pago", "confirmado"]);
    if ((count ?? 0) >= MAX_ACTIVE_APPTS) return { ok: false, error: "limite_turnos" };
  }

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

  const { data: leadRow } = await db
    .from("leads")
    .insert({ contact_id: c.contactId, channel_source: "web" })
    .select("id")
    .single();

  const { error } = await db
    .from("appointments")
    .insert({
      doctor_id: v.doctorId,
      contact_id: c.contactId,
      lead_id: (leadRow as { id: string } | null)?.id ?? null,
      starts_at: new Date(startMs).toISOString(),
      ends_at: new Date(startMs + v.durationMin * 60_000).toISOString(),
      status: "pendiente_pago",
      origin: "web",
      fee_amount: (doctor as { fee_amount: number | null }).fee_amount ?? null,
    })
    .select("id")
    .single();
  if (error) {
    return { ok: false, error: (error as { code?: string }).code === PG_EXCLUSION_VIOLATION ? "slot_ocupado" : "error" };
  }

  await db.from("consents").insert({
    contact_id: c.contactId,
    kind: "booking_web",
    accepted_at: new Date().toISOString(),
  });
  return { ok: true };
}
