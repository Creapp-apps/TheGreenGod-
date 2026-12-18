"use server";

import { requestTenantDb } from "@/lib/tenant/request-db";
import { checkHoneypot, hashId } from "@/lib/publico/anti-abuso";
import { clientIpHash } from "@/lib/publico/client-ip";
import { rateLimitWait } from "@/lib/publico/rate-limit";
import { findActiveMember } from "@/lib/turnos/active-member";
import { asociacionWebDatosSchema, asociacionWebSchema, leadFormSchema, publicBookingSchema } from "@/lib/publico/schemas";
import { buildDeclaracionJurada, type DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { buildSolicitudAlta } from "@/lib/asociacion/solicitud-alta";
import { firmaAltaAtWeb } from "@/lib/asociacion/solicitud-borrador";
import { getClubTz } from "@/lib/time/zone";
import { BOT_FAQ_KEY, parseBotFaq } from "@/lib/bot/faq-config";
import { asPaymentInfo, type PaymentInfo } from "@/lib/clinica/payment-info";
import { PUBLIC_PROFILE_COLUMNS, PUBLIC_PROFILE_COLUMNS_BASE, toPublicProfile, type PublicDoctorProfile } from "@/lib/clinica/public-profile";
import { getTenantStorage } from "@/lib/tenant/storage";
import { signTicket, verifyTicket, type BookingTicket } from "@/lib/turnos/booking-ticket";
import { isValidLinkCode, normalizeLinkCode } from "@/lib/reprocann/link-code";
import { parseIntake } from "@/lib/turnos/intake";
import { checkProof } from "@/lib/turnos/proof-check";
import { checkConsent, type ConsentCheck, type ConsentExpected } from "@/lib/asociacion/consent-check";
import { cleanProofName, parsePaymentProof, pdfHasActiveContent, PROOF_BUCKET, PROOF_DAILY_CAP, PROOF_DIR, PROOF_MAX_BYTES, proofPath, proofSigText, sniffProof, PROOF_FILE_RE, type PaymentProof } from "@/lib/turnos/payment-proof";
import { resolveContactId } from "@/lib/socios/contacts";
import { refreshContactFromForm } from "@/lib/asociacion/contact-refresh";
import { createAsociacionLead, loadOrg, toPatient } from "@/lib/asociacion/submit";
import { after } from "next/server";
import { reviewLeadDocuments } from "@/lib/incorporacion/doc-review";
import { DOC_KINDS, docDir, isDocKind, type DocKind, type DocRef } from "@/lib/asociacion/documentos";
import { detectSides } from "@/lib/incorporacion/doc-sides";
import { inspectUpload } from "@/lib/asociacion/doc-gate";
import { enviarCopiaFirmada } from "@/lib/asociacion/copia-email";
import type { Slot } from "@/lib/turnos/slots";
import { bookAppointmentCore, listBookableDoctors, listSlotsInRange, saveLinkCode } from "@/lib/turnos/public-booking";

type PublicDoctor = Awaited<ReturnType<typeof listBookableDoctors>>[number];

export async function getPublicDoctors(): Promise<PublicDoctor[]> {
  return listBookableDoctors(await requestTenantDb());
}

/** Doctores + zona horaria para el toast de reserva (cliente). */
export type DoctorPayment = PaymentInfo & { doctorId: string; doctorName: string };

export async function getPublicBookingSetup(): Promise<{ doctors: PublicDoctor[]; tz: string; consulta: string; payments: DoctorPayment[] }> {
  const db = await requestTenantDb();
  const [doctors, tz, faq] = await Promise.all([
    listBookableDoctors(db),
    getClubTz(db),
    // «Valor consulta médica» cargado en Ajustes: es el único valor que se le muestra a la persona (si falla, no se muestra).
    Promise.resolve(db.from("business_settings").select("value").eq("key", BOT_FAQ_KEY).maybeSingle()).catch(() => null),
  ]);
  // Datos de cobro que cada médico cargó en Configuración (sin la columna aún migrada, no hay paso de pago).
  const pay = await Promise.resolve(db.from("doctors").select("id,full_name,payment_info").eq("active", true).order("full_name")).catch(() => null);
  const payments: DoctorPayment[] = [];
  for (const r of (pay?.data ?? []) as { id: string; full_name: string; payment_info: unknown }[]) {
    const info = asPaymentInfo(r.payment_info);
    if (info) payments.push({ doctorId: r.id, doctorName: r.full_name, ...info });
  }
  return { doctors, tz, consulta: parseBotFaq(faq?.data?.value).consulta, payments };
}

/** Ficha pública del profesional (formación y registros, sin datos sensibles) para que el paciente sepa con quién se atiende. */
export async function getPublicDoctorProfile(doctorId: string): Promise<PublicDoctorProfile | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(doctorId ?? "")) return null;
  const db = await requestTenantDb();
  let res: { data: unknown; error?: { code?: string } | null } | null = await Promise.resolve(db.from("doctors").select(PUBLIC_PROFILE_COLUMNS).eq("id", doctorId).eq("active", true).maybeSingle()).catch(() => null);
  // Migración de `credentials` pendiente (42703): se muestra la ficha sin los títulos extra.
  if (res?.error?.code === "42703") res = await Promise.resolve(db.from("doctors").select(PUBLIC_PROFILE_COLUMNS_BASE).eq("id", doctorId).eq("active", true).maybeSingle()).catch(() => null);
  return res?.data ? toPublicProfile(res.data as unknown as Record<string, unknown>) : null;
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

export async function submitLead(input: unknown): Promise<{ ok: boolean; error?: string; retryAfter?: number }> {
  const raw = (input ?? {}) as { website?: string | null };
  if (checkHoneypot(raw.website)) return { ok: true };
  const parsed = leadFormSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "datos_invalidos" };
  const v = parsed.data;
  const ident = (v.telefono || v.email || "").toLowerCase();
  const leadWait = await rateLimitWait("lead", await clientIpHash(), ident ? hashId(ident) : null);
  if (leadWait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: leadWait };

  const db = await requestTenantDb();
  const c = await resolveContactId(db, {
    email: v.email ?? null,
    phone: v.telefono ?? null,
    display: v.nombre,
  });
  if (c.error || !c.contactId) return { ok: false, error: "error" };
  if (c.found) await refreshContactFromForm(db, c.contactId, { display: v.nombre, email: v.email ?? null, phone: v.telefono ?? null });
  const { error: ce } = await db.from("consents").insert({
    contact_id: c.contactId,
    kind: "lead_web",
    accepted_at: new Date().toISOString(),
  });
  if (ce) return { ok: false, error: "error" };
  const { error: le } = await db
    .from("leads")
    .insert({ contact_id: c.contactId, channel_source: "consulta", notes: v.mensaje ?? null })
    .select("id")
    .single();
  if (le) return { ok: false, error: "error" };
  return { ok: true };
}

// Paso 2 del formulario de asociación: arma la declaración jurada con los datos
// cargados + los de la ONG (Ajustes) para mostrarla antes de firmar. No escribe nada.
export async function previewDeclaracion(
  input: unknown,
): Promise<{ ok: true; doc: DjDocument; solicitud: DjDocument } | { ok: false; error: string }> {
  const parsed = asociacionWebDatosSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "datos_invalidos" };
  const org = await loadOrg(await requestTenantDb());
  const patient = toPatient(parsed.data);
  const built = buildDeclaracionJurada(patient, org, new Date());
  // La nota de solicitud de membresía se firma en el paso Documentos: se arma acá con los mismos datos.
  const solicitud = buildSolicitudAlta(patient, org, new Date());
  if (!built.ok || !solicitud.ok) {
    console.error("[asociacion] DJ no disponible: completar razón social y CUIT en /admin/ajustes");
    return { ok: false, error: "documento_no_disponible" };
  }
  return { ok: true, doc: built.doc, solicitud: solicitud.doc };
}

// Camino A: solicitud de asociación (socio con REPROCANN activo). Crea un lead
// con channel_source='asociacion', los campos REPROCANN y la declaración jurada
// firmada a mano (texto exacto + firma + hash como evidencia). No crea socio ni notifica.
/** Relee el consentimiento ya guardado y lo cruza con nombre y DNI. Nunca falla ni bloquea: sin lectura queda «sin_verificar». */
async function reviewConsent(tenantId: string, file: string, contentType: string | null, expected: ConsentExpected): Promise<ConsentCheck> {
  try {
    const url = await getTenantStorage(tenantId).signedUrl(PROOF_BUCKET, `${tenantId}/consentimientos/${file}`, 60);
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return { status: "sin_verificar", motivo: "sin_lectura" };
    const bytes = new Uint8Array(await res.arrayBuffer());
    return await checkConsent(bytes, contentType || sniffProof(bytes)?.mime || "application/octet-stream", expected);
  } catch {
    return { status: "sin_verificar", motivo: "sin_lectura" };
  }
}

export async function submitAsociacion(input: unknown): Promise<{ ok: boolean; error?: string; retryAfter?: number }> {
  const raw = (input ?? {}) as { website?: string | null };
  if (checkHoneypot(raw.website)) return { ok: true };
  const parsed = asociacionWebSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "datos_invalidos" };
  const v = parsed.data;

  // Sin la solicitud firmada no hay nada que hacer: se avisa ya, sin gastar un intento del límite ni leer archivos.
  if (!v.firma_alta) return { ok: false, error: "solicitud_pendiente" };

  const ident = (v.telefono || v.email || "").toLowerCase();
  const asocWait = await rateLimitWait("asociacion", await clientIpHash(), ident ? hashId(ident) : null);
  if (asocWait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: asocWait };

  const db = await requestTenantDb();
  let consentCheck: ConsentCheck | undefined;
  // El archivo lo subió este mismo flujo: se confirma que existe en la carpeta de esta ONG antes de enlazarlo al trámite.
  if (v.consentimiento_doc) {
    if (!db.tenantId) return { ok: false, error: "error" };
    const info = await getTenantStorage(db.tenantId).stat(PROOF_BUCKET, `${db.tenantId}/consentimientos/${v.consentimiento_doc.file}`).catch(() => null);
    if (!info) return { ok: false, error: "datos_invalidos" };
    consentCheck = await reviewConsent(db.tenantId, v.consentimiento_doc.file, info.contentType, { nombre: v.nombre, apellido: v.apellido, dni: v.dni });
  }
  // Documentos del paso previo (DNI y credencial): se confirma que cada archivo exista en la carpeta de ESTA ONG antes de enlazarlo.
  const docs: Partial<Record<DocKind, DocRef>> = {};
  const rawDocs = (raw as { documentos?: unknown }).documentos;
  if (rawDocs && typeof rawDocs === "object" && db.tenantId) {
    for (const k of DOC_KINDS) {
      if (k === "consentimiento") continue;
      const r = (rawDocs as Record<string, unknown>)[k] as { file?: unknown; name?: unknown } | undefined;
      if (!r || typeof r.file !== "string" || !PROOF_FILE_RE.test(r.file)) continue;
      const info = await getTenantStorage(db.tenantId).stat(PROOF_BUCKET, `${db.tenantId}/documentos/${r.file}`).catch(() => null);
      if (info) docs[k] = { file: r.file, name: typeof r.name === "string" ? r.name.slice(0, 120) : "" };
    }
  }
  const cultivoAt = (raw as { cultivo_ok?: unknown }).cultivo_ok === true ? new Date().toISOString() : null;
  const res = await createAsociacionLead(db, v, v.firma, new Date(), docs, consentCheck, cultivoAt, { firma: v.firma_alta, firmadaAt: firmaAltaAtWeb(v.firma_alta_at, new Date()) });
  if (res.copia) await enviarCopiaFirmada(db.tenantId, res.copia);
  // Los documentos que subió la persona pasan por el lector de IA del equipo, después de responder (no demora la firma).
  if (res.ok && res.leadId && db.tenantId) {
    const tid = db.tenantId;
    const lid = res.leadId;
    after(() => reviewLeadDocuments(tid, lid));
  }
  return { ok: res.ok, error: res.error };
}

/**
 * FormData: file (PDF/JPG/PNG/WebP, hasta 4 MB: lo comprime el navegador). Sube el comprobante de pago al bucket privado y devuelve solo su nombre.
 * Es un endpoint público, así que no confía en nada de lo que manda el navegador: el tipo sale de los bytes, el peso del archivo
 * real, el nombre lo genera el servidor y hay topes por IP y por ONG.
 */
export async function uploadPaymentProof(form: FormData): Promise<{ ok: true; proof: PaymentProof } | { ok: false; error: string; retryAfter?: number }> {
  const file = form.get("file");
  const doctorId = String(form.get("doctorId") ?? "");
  if (!isUuidStr(doctorId)) return { ok: false, error: "archivo_invalido" };
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: "archivo_invalido" };
  if (file.size > PROOF_MAX_BYTES) return { ok: false, error: "archivo_grande" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffProof(bytes);
  if (!kind) return { ok: false, error: "tipo_no_permitido" };
  if (kind.mime === "application/pdf" && pdfHasActiveContent(bytes)) return { ok: false, error: "tipo_no_permitido" };
  const proofWait = await rateLimitWait("proof", await clientIpHash());
  if (proofWait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: proofWait };
  const db = await requestTenantDb();
  const tenantId = db.tenantId;
  if (!tenantId) return { ok: false, error: "error" };
  // Tope diario de la ONG entera (ataque desde muchas IP): rateLimit ya registró este intento.
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db.from("public_submissions").select("id", { count: "exact", head: true }).eq("kind", "proof").gte("created_at", since);
  if ((count ?? 0) > PROOF_DAILY_CAP) return { ok: false, error: "demasiados_intentos" };
  // Revisión automática: ¿es un comprobante y el destino es la cuenta de ESTA profesional? Un archivo que no lo es no se guarda.
  const expected = await doctorPaymentInfo(db, doctorId);
  if (!expected) return { ok: false, error: "error" };
  const verdict = await checkProof(bytes, kind.mime, expected);
  if (!verdict.ok) return { ok: false, error: verdict.reason };
  const name = `${crypto.randomUUID()}.${kind.ext}`;
  try {
    await getTenantStorage(tenantId).upload(PROOF_BUCKET, `${PROOF_DIR}/${name}`, new Blob([bytes as BlobPart], { type: kind.mime }), { contentType: kind.mime, upsert: false });
  } catch (e) {
    console.error("[turnos] uploadPaymentProof falló", e);
    return { ok: false, error: "error_subir" };
  }
  const { check } = verdict;
  return { ok: true, proof: { file: name, name: cleanProofName(file instanceof File ? file.name : ""), check: { ...check, sig: hashId(proofSigText(tenantId, name, check.status)) } } };
}

/**
 * ¿La persona que está sacando turno ya es socia activa? Se avisa con su nombre de pila. Solo devuelve el nombre de pila (nunca
 * otros datos) y tiene tope por IP, para que no sirva para averiguar quién es socio probando números o DNI.
 */
export async function checkActiveMember(input: { dni?: unknown; email?: unknown; telefono?: unknown }): Promise<{ socio: false } | { socio: true; nombre: string }> {
  const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 120) : null);
  const wait = await rateLimitWait("socio_check", await clientIpHash());
  if (wait > 0) return { socio: false };
  const hit = await findActiveMember(await requestTenantDb(), { dni: str(input?.dni), email: str(input?.email), telefono: str(input?.telefono) });
  return hit ? { socio: true, nombre: hit.nombre } : { socio: false };
}

/** Dirección de cultivo de la ONG (para el paso de documentos del formulario web). null = no la cargó: no se exige. */
export async function getCultivoWeb(): Promise<{ address: string | null }> {
  const db = await requestTenantDb();
  if (!db.tenantId) return { address: null };
  return { address: (await loadOrg(db)).cultivo_address ?? null };
}

/**
 * FormData: file. Sube un documento de la persona (DNI o credencial, frente o dorso) desde el formulario web, antes de firmar.
 * Mismas defensas que el consentimiento: tipo por bytes, nombre del servidor, topes por IP y por ONG.
 */
export async function uploadDocumentoWeb(kind: string, form: FormData): Promise<{ ok: true; name: string; doc: { file: string; name: string }; tambien?: DocKind; aviso?: { leido: string } } | { ok: false; error: string; retryAfter?: number }> {
  if (!isDocKind(kind)) return { ok: false, error: "tipo_invalido" };
  const file = form.get("file");
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: "archivo_invalido" };
  if (file.size > PROOF_MAX_BYTES) return { ok: false, error: "archivo_grande" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffProof(bytes);
  if (!sniffed || (sniffed.mime === "application/pdf" && pdfHasActiveContent(bytes))) return { ok: false, error: "tipo_no_permitido" };
  const db = await requestTenantDb();
  const tenantId = db.tenantId;
  if (!tenantId) return { ok: false, error: "error" };
  // Tope por IP (holgado: son cuatro archivos por solicitud) y por ONG entera.
  // Tope por IP con espera corta y conocida: se devuelve cuánto falta para que el navegador muestre la cuenta regresiva.
  const wait = await rateLimitWait("doc_web", await clientIpHash());
  if (wait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: wait };
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db.from("public_submissions").select("id", { count: "exact", head: true }).eq("kind", "doc_web").gte("created_at", since);
  if ((count ?? 0) > PROOF_DAILY_CAP * 2) return { ok: false, error: "limite_diario" };
  // Revisión con IA antes de guardar: un archivo que claramente es otro documento se rechaza (sin guardarlo); si la credencial trae un
  // cultivo distinto al de la ONG, solo se avisa. Las credenciales de una sola hoja (frente y dorso juntos) dejan de pedir el dorso.
  const [gate, verdict] = await Promise.all([
    inspectUpload(kind, bytes, sniffed.mime, kind === "credencial_frente" ? (await loadOrg(db)).cultivo_address : null),
    kind === "credencial_frente" ? detectSides(bytes, sniffed.mime, "credencial", "frente") : Promise.resolve(null),
  ]);
  if (gate.wrong) return { ok: false, error: "documento_incorrecto" };
  const aviso = gate.cultivo;
  const stored = `${crypto.randomUUID()}.${sniffed.ext}`;
  const name = cleanProofName(file instanceof File ? file.name : "");
  try {
    await getTenantStorage(tenantId).upload(PROOF_BUCKET, `${docDir(kind)}/${stored}`, new Blob([bytes as BlobPart], { type: sniffed.mime }), { contentType: sniffed.mime, upsert: false });
  } catch (e) {
    console.error("[asociacion] uploadDocumentoWeb falló", e instanceof Error ? e.message : e);
    return { ok: false, error: "error_subir" };
  }
  return { ok: true, name, doc: { file: stored, name }, ...(verdict?.ambas ? { tambien: "credencial_dorso" as const } : {}), ...(aviso ? { aviso } : {}) };
}

const isUuidStr = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Datos de cobro del médico (null si no tiene o la columna aún no existe). */
async function doctorPaymentInfo(db: Awaited<ReturnType<typeof requestTenantDb>>, doctorId: string) {
  const r = await Promise.resolve(db.from("doctors").select("payment_info").eq("id", doctorId).eq("active", true).maybeSingle()).catch(() => null);
  return asPaymentInfo((r?.data as { payment_info?: unknown } | null)?.payment_info);
}

export async function publicBookAppointment(input: unknown): Promise<{ ok: boolean; error?: string; ticket?: BookingTicket; retryAfter?: number }> {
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

  const bookWait = await rateLimitWait("booking", await clientIpHash(), hashId(v.telefono.trim()));
  if (bookWait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: bookWait };

  const bookDb = await requestTenantDb();
  // Si ya es socia/o activo no corresponde un turno de alta: se corta acá aunque el navegador no lo haya comprobado.
  if (await findActiveMember(bookDb, { dni: v.dni, email: v.email, telefono: v.telefono })) return { ok: false, error: "ya_es_socio" };
  // El comprobante solo se adjunta si de verdad lo subió este servidor a ESTA ONG (el nombre es un UUID, pero se comprueba).
  let proof = parsePaymentProof(v.paymentProof);
  const tid = bookDb.tenantId;
  if (proof && tid) {
    const info = await getTenantStorage(tid).stat(PROOF_BUCKET, proofPath(tid, proof.file)).catch(() => null);
    // La revisión viaja firmada por este servidor: sin firma válida (o sin archivo) el comprobante no cuenta.
    const sig = proof.check?.sig;
    const valid = !!(info && proof.check && sig && sig === hashId(proofSigText(tid, proof.file, proof.check.status)));
    if (!valid) proof = null;
    else if (proof.check) proof = { ...proof, check: { ...proof.check, sig: undefined } };
  }
  // La historia clínica es obligatoria: se valida de nuevo acá, el navegador no es de fiar.
  const intake = parseIntake(v.intake);
  if (!intake) return { ok: false, error: "ficha_requerida" };
  // Si la profesional cobra por transferencia, no se reserva sin un comprobante revisado por el servidor.
  if (!proof && (await doctorPaymentInfo(bookDb, v.doctorId))) return { ok: false, error: "comprobante_requerido" };
  const r = await bookAppointmentCore(bookDb, {
    doctorId: v.doctorId,
    startsAt: v.startsAt,
    durationMin: v.durationMin,
    nombre: v.nombre,
    dni: v.dni,
    telefono: v.telefono,
    email: v.email,
    codigoVinculacion: v.codigoVinculacion,
    paymentProof: proof ?? undefined,
    intake,
    origin: "web",
    consentKind: "booking_web",
  });
  // Solo ok/error al navegador: leadId/contactId son internos y no deben serializarse al público.
  // El ticket firmado permite cargar el código de vinculación después de reservar (ver submitLinkCodeLater).
  return r.ok ? { ok: true, ...(r.appointmentId && tid ? { ticket: signTicket(tid, r.appointmentId) } : {}) } : { ok: false, error: r.error };
}

/**
 * Carga el código de vinculación DESPUÉS de reservar (quien empieza el trámite todavía no lo tiene al reservar).
 * Sin cuenta: se exige el ticket firmado que devolvió la reserva, solo vale para ese turno y por 48 h.
 * Como siempre, no pisa un código ya cargado.
 */
export async function submitLinkCodeLater(input: { ticket?: unknown; code?: unknown }): Promise<{ ok: true } | { ok: false; error: string; retryAfter?: number }> {
  const code = normalizeLinkCode(typeof input?.code === "string" ? input.code : "");
  if (!isValidLinkCode(code)) return { ok: false, error: "codigo_invalido" };
  const t = (input?.ticket ?? {}) as { id?: unknown; sig?: unknown };
  const db = await requestTenantDb();
  const tid = db.tenantId;
  if (!tid || !verifyTicket(tid, t)) return { ok: false, error: "no_autorizado" };
  const linkWait = await rateLimitWait("linkcode", await clientIpHash(), hashId(String(t.id)));
  if (linkWait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: linkWait };
  const { data } = await db.from("appointments").select("contact_id,doctor_id,created_at").eq("id", String(t.id)).maybeSingle();
  const row = data as { contact_id: string; doctor_id: string; created_at: string } | null;
  if (!row || Date.now() - Date.parse(row.created_at) > 48 * 3_600_000) return { ok: false, error: "no_autorizado" };
  await saveLinkCode(db, { contactId: row.contact_id, doctorId: row.doctor_id, appointmentId: String(t.id), code });
  return { ok: true };
}
