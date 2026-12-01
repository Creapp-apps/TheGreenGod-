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
import type { Slot } from "@/lib/turnos/slots";
import { bookAppointmentCore, listBookableDoctors, listSlotsInRange } from "@/lib/turnos/public-booking";

type PublicDoctor = Awaited<ReturnType<typeof listBookableDoctors>>[number];

export async function getPublicDoctors(): Promise<PublicDoctor[]> {
  return listBookableDoctors(createAdminClient());
}

/** Doctores + zona horaria para el toast de reserva (cliente). */
export async function getPublicBookingSetup(): Promise<{ doctors: PublicDoctor[]; tz: string }> {
  const [doctors, tz] = await Promise.all([getPublicDoctors(), getClubTz()]);
  return { doctors, tz };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function getPublicAvailability(
  doctorId: string,
  range: { from: string; to: string },
): Promise<Slot[]> {
  if (!DATE_RE.test(range?.from ?? "") || !DATE_RE.test(range?.to ?? "")) return [];
  return listSlotsInRange(createAdminClient(), doctorId, range, await getClubTz());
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

  if (await rateLimit("booking", await clientIpHash(), hashId(v.telefono.trim()))) {
    return { ok: false, error: "demasiados_intentos" };
  }

  return bookAppointmentCore(createAdminClient(), {
    doctorId: v.doctorId,
    startsAt: v.startsAt,
    durationMin: v.durationMin,
    nombre: v.nombre,
    dni: v.dni,
    telefono: v.telefono,
    email: v.email,
    origin: "web",
    consentKind: "booking_web",
  });
}
