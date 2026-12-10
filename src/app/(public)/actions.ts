"use server";

import { requestTenantDb } from "@/lib/tenant/request-db";
import { checkHoneypot, hashId } from "@/lib/publico/anti-abuso";
import { clientIpHash } from "@/lib/publico/client-ip";
import { rateLimit } from "@/lib/publico/rate-limit";
import { asociacionWebDatosSchema, asociacionWebSchema, leadFormSchema, publicBookingSchema } from "@/lib/publico/schemas";
import { buildDeclaracionJurada, type DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { getClubTz } from "@/lib/time/zone";
import { resolveContactId } from "@/lib/socios/contacts";
import { createAsociacionLead, loadOrg, toPatient } from "@/lib/asociacion/submit";
import { enviarCopiaFirmada } from "@/lib/asociacion/copia-email";
import type { Slot } from "@/lib/turnos/slots";
import { bookAppointmentCore, listBookableDoctors, listSlotsInRange } from "@/lib/turnos/public-booking";

type PublicDoctor = Awaited<ReturnType<typeof listBookableDoctors>>[number];

export async function getPublicDoctors(): Promise<PublicDoctor[]> {
  return listBookableDoctors(await requestTenantDb());
}

/** Doctores + zona horaria para el toast de reserva (cliente). */
export async function getPublicBookingSetup(): Promise<{ doctors: PublicDoctor[]; tz: string }> {
  const db = await requestTenantDb();
  const [doctors, tz] = await Promise.all([listBookableDoctors(db), getClubTz(db)]);
  return { doctors, tz };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function getPublicAvailability(
  doctorId: string,
  range: { from: string; to: string },
): Promise<Slot[]> {
  if (!DATE_RE.test(range?.from ?? "") || !DATE_RE.test(range?.to ?? "")) return [];
  const db = await requestTenantDb();
  return listSlotsInRange(db, doctorId, range, await getClubTz(db));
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

  const db = await requestTenantDb();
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

// Paso 2 del formulario de asociación: arma la declaración jurada con los datos
// cargados + los de la ONG (Ajustes) para mostrarla antes de firmar. No escribe nada.
export async function previewDeclaracion(
  input: unknown,
): Promise<{ ok: true; doc: DjDocument } | { ok: false; error: string }> {
  const parsed = asociacionWebDatosSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "datos_invalidos" };
  const built = buildDeclaracionJurada(toPatient(parsed.data), await loadOrg(await requestTenantDb()), new Date());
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
  const parsed = asociacionWebSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "datos_invalidos" };
  const v = parsed.data;

  const ident = (v.telefono || v.email || "").toLowerCase();
  if (await rateLimit("asociacion", await clientIpHash(), ident ? hashId(ident) : null)) {
    return { ok: false, error: "demasiados_intentos" };
  }

  const db = await requestTenantDb();
  const res = await createAsociacionLead(db, v, v.firma, new Date());
  if (res.copia) await enviarCopiaFirmada(db.tenantId, res.copia);
  return { ok: res.ok, error: res.error };
}

export async function publicBookAppointment(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const raw = (input ?? {}) as { website?: string | null };
  if (checkHoneypot(raw.website)) return { ok: true };
  const parsed = publicBookingSchema.safeParse(input);
  if (!parsed.success) {
    const onlyCode = parsed.error.issues.every((i) => i.path[0] === "codigoVinculacion");
    return { ok: false, error: onlyCode ? "codigo_invalido" : "datos_invalidos" };
  }
  const v = parsed.data;

  const startMs = Date.parse(v.startsAt);
  if (Number.isNaN(startMs) || startMs <= Date.now()) return { ok: false, error: "slot_invalido" };

  if (await rateLimit("booking", await clientIpHash(), hashId(v.telefono.trim()))) {
    return { ok: false, error: "demasiados_intentos" };
  }

  const r = await bookAppointmentCore(await requestTenantDb(), {
    doctorId: v.doctorId,
    startsAt: v.startsAt,
    durationMin: v.durationMin,
    nombre: v.nombre,
    dni: v.dni,
    telefono: v.telefono,
    email: v.email,
    codigoVinculacion: v.codigoVinculacion,
    origin: "web",
    consentKind: "booking_web",
  });
  // Solo ok/error al navegador: leadId/contactId son internos y no deben serializarse al público.
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}
