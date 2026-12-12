"use server";

import { revalidatePath } from "next/cache";
import { requirePermission, type Profile } from "@/lib/auth/roles";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { ensureMyDoctor } from "@/lib/clinica/ensure-doctor";
import { getTenantStorage } from "@/lib/tenant/storage";
import { getClubTz } from "@/lib/time/zone";
import { todayInTz } from "@/lib/expedientes/dates";
import { asPaymentInfo, paymentInfoSchema, type PaymentInfo, type PaymentInfoInput } from "@/lib/clinica/payment-info";
import { safeFileName } from "@/lib/clinica/logic";
import {
  CREDENTIAL_MAX,
  DOCTOR_DOC_MAX,
  DOCTOR_DOC_MAX_BYTES,
  DOCTOR_DOC_MIMES,
  DOC_TYPE_KEYS,
  doctorProfileSchema,
  profileCompletion,
  type Completion,
  type DoctorCredential,
  type DoctorDoc,
  type DoctorProfileInput,
} from "@/lib/clinica/doctor-profile";

// Configuración del propio médico: ficha profesional y documentación. Siempre la ficha vinculada al usuario de la sesión.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const BUCKET = "org-documents" as const;

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

const COLUMNS =
  "id,full_name,dni,cuit,birth_date,email,phone,address,city,province,especialidad,degree_title,university,graduation_year,matricula,matricula_jurisdiction,refeps,reprocann_prescriber,bio,documents,credentials,signature_path,payment_info,avatar_url";

// Variantes literales para migraciones pendientes (el escáner de permisos exige selects literales).
const COLUMNS_NO_PAYMENT =
  "id,full_name,dni,cuit,birth_date,email,phone,address,city,province,especialidad,degree_title,university,graduation_year,matricula,matricula_jurisdiction,refeps,reprocann_prescriber,bio,documents,credentials,signature_path,avatar_url";
const COLUMNS_BASE =
  "id,full_name,dni,cuit,birth_date,email,phone,address,city,province,especialidad,degree_title,university,graduation_year,matricula,matricula_jurisdiction,refeps,reprocann_prescriber,bio,documents,signature_path,avatar_url";

export type MyProfile = {
  hasDoctor: boolean;
  profile: Record<string, string | number | null>;
  documents: DoctorDoc[];
  credentials: DoctorCredential[];
  payment: PaymentInfo | null;
  avatarUrl: string | null;
  hasSignature: boolean;
  completion: Completion;
};

async function ctx() {
  const profile = await requirePermission("clinica.escribir");
  const db = getTenantDb(profile.tenantId);
  return { profile, db, doctorId: await ensureMyDoctor(profile, db) };
}

const asDocs = (v: unknown): DoctorDoc[] => (Array.isArray(v) ? (v as DoctorDoc[]).filter((d) => d && typeof d.id === "string" && typeof d.path === "string") : []);

const asCredentials = (v: unknown): DoctorCredential[] =>
  Array.isArray(v) ? (v as DoctorCredential[]).filter((d) => d && typeof d.id === "string" && typeof d.title === "string") : [];

export async function getMyProfile(): Promise<MyProfile> {
  const c = await ctx();
  const today = todayInTz(new Date(), await getClubTz());
  if (!c.doctorId) return { hasDoctor: false, profile: {}, documents: [], credentials: [], payment: null, avatarUrl: null, hasSignature: false, completion: profileCompletion({}, [], today) };
  let res = await c.db.from("doctors").select(COLUMNS).eq("id", c.doctorId).maybeSingle();
  // Migración de `credentials` pendiente (42703): se lee sin esa columna y la ficha sigue abriendo.
  if (res.error?.code === "42703") res = (await c.db.from("doctors").select(COLUMNS_BASE).eq("id", c.doctorId).maybeSingle()) as typeof res;
  if (res.error?.code === "42703") res = (await c.db.from("doctors").select(COLUMNS_NO_PAYMENT).eq("id", c.doctorId).maybeSingle()) as typeof res;
  const { data, error } = res;
  // Un error real (por ejemplo una migración sin aplicar) no se disfraza de "sin ficha".
  if (error) {
    console.error("[configuracion] no se pudo leer la ficha", { code: error.code });
    throw new Error("No se pudo leer tu perfil profesional.");
  }
  const row = (data ?? {}) as Record<string, unknown>;
  const documents = asDocs(row.documents);
  const { documents: _d, credentials: _c, payment_info: _p, avatar_url, signature_path, ...profile } = row;
  void _d;
  void _c;
  void _p;
  return {
    hasDoctor: !!data,
    profile: profile as MyProfile["profile"],
    documents,
    credentials: asCredentials(row.credentials),
    payment: asPaymentInfo(row.payment_info),
    avatarUrl: typeof avatar_url === "string" ? avatar_url : null,
    hasSignature: !!signature_path,
    completion: profileCompletion(profile, documents, today),
  };
}

export async function saveMyProfile(input: DoctorProfileInput): Promise<Result> {
  const c = await ctx();
  if (!c.doctorId) return fail("sin_ficha");
  const parsed = doctorProfileSchema.safeParse(input);
  if (!parsed.success) return fail("datos_invalidos");
  const v = parsed.data;
  const { error } = await c.db
    .from("doctors")
    .update({
      full_name: v.full_name,
      dni: v.dni ?? null,
      cuit: v.cuit ?? null,
      birth_date: v.birth_date ?? null,
      email: v.email ?? null,
      phone: v.phone ?? null,
      especialidad: v.especialidad ?? null,
      degree_title: v.degree_title ?? null,
      university: v.university ?? null,
      graduation_year: v.graduation_year ?? null,
      matricula: v.matricula ?? null,
      matricula_jurisdiction: v.matricula_jurisdiction ?? null,
      refeps: v.refeps ?? null,
      reprocann_prescriber: v.reprocann_prescriber ?? null,
      bio: v.bio ?? null,
    })
    .eq("id", c.doctorId);
  if (error) return fail("error_guardar");
  revalidatePath("/admin/configuracion");
  revalidatePath("/admin/panel-medico");
  return { ok: true };
}

const PHOTO_BUCKET = "doctor-photos";
const MAX_PHOTO_BYTES = 1_000_000;
const photoRel = (doctorId: string) => `${doctorId.toLowerCase()}.webp`;

/** FormData: photo (Blob WebP recortado, hasta 1 MB). Foto de perfil del propio médico, visible para el paciente al elegir profesional. */
export async function saveMyPhoto(form: FormData): Promise<Result<{ url: string }>> {
  const c = await ctx();
  if (!c.doctorId) return fail("sin_ficha");
  const file = form.get("photo");
  if (!(file instanceof Blob) || file.size === 0 || file.type !== "image/webp") return fail("foto_invalida");
  if (file.size > MAX_PHOTO_BYTES) return fail("foto_muy_grande");
  let url: string;
  try {
    const storage = getTenantStorage(c.profile.tenantId);
    const path = await storage.upload(PHOTO_BUCKET, photoRel(c.doctorId), file, { contentType: "image/webp", upsert: true, cacheControl: "3600" });
    url = `${storage.publicUrl(PHOTO_BUCKET, path)}?v=${Date.now()}`;
  } catch (e) {
    console.error("[configuracion] saveMyPhoto falló", e);
    return fail("error_foto");
  }
  const { error } = await c.db.from("doctors").update({ avatar_url: url }).eq("id", c.doctorId);
  if (error) return fail("error_foto");
  revalidatePath("/admin/configuracion");
  revalidatePath("/turnos");
  return { ok: true, url };
}

export async function removeMyPhoto(): Promise<Result> {
  const c = await ctx();
  if (!c.doctorId) return fail("sin_ficha");
  try {
    await getTenantStorage(c.profile.tenantId).remove(PHOTO_BUCKET, [`${c.profile.tenantId}/${photoRel(c.doctorId)}`]);
  } catch (e) {
    console.error("[configuracion] removeMyPhoto: no se pudo borrar el archivo", e);
  }
  const { error } = await c.db.from("doctors").update({ avatar_url: null }).eq("id", c.doctorId);
  if (error) return fail("error_foto");
  revalidatePath("/admin/configuracion");
  revalidatePath("/turnos");
  return { ok: true };
}

/** Datos de cobro que ve el paciente al iniciar el trámite. Vacío todo = quitarlos. */
export async function saveMyPaymentInfo(input: PaymentInfoInput | null): Promise<Result> {
  const c = await ctx();
  if (!c.doctorId) return fail("sin_ficha");
  const empty = !input || Object.values(input).every((v) => v == null || (typeof v === "string" && v.trim() === ""));
  let value: PaymentInfo | null = null;
  if (!empty) {
    const parsed = paymentInfoSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues.some((i) => i.message === "cbu_o_alias") ? "cbu_o_alias" : "datos_invalidos");
    value = asPaymentInfo(parsed.data);
  }
  const { error } = await c.db.from("doctors").update({ payment_info: value as never }).eq("id", c.doctorId);
  if (error) return fail("error_guardar");
  revalidatePath("/admin/configuracion");
  revalidatePath("/turnos");
  return { ok: true };
}

/** FormData: type (clave de DOCTOR_DOC_TYPES), expires_on (opcional, YYYY-MM-DD), file (PDF/JPG/PNG/WebP, hasta 10 MB). */
export async function addMyDocument(form: FormData): Promise<Result<{ document: DoctorDoc }>> {
  const c = await ctx();
  if (!c.doctorId) return fail("sin_ficha");
  const file = form.get("file");
  const type = String(form.get("type") ?? "");
  const expiresRaw = String(form.get("expires_on") ?? "");
  if (!(file instanceof File) || !DOC_TYPE_KEYS.includes(type)) return fail("archivo_invalido");
  if (expiresRaw && !YMD.test(expiresRaw)) return fail("datos_invalidos");
  if (file.size === 0 || file.size > DOCTOR_DOC_MAX_BYTES) return fail("archivo_grande");
  if (!(DOCTOR_DOC_MIMES as readonly string[]).includes(file.type)) return fail("tipo_no_permitido");
  const { data } = await c.db.from("doctors").select("documents").eq("id", c.doctorId).maybeSingle();
  if (!data) return fail("sin_ficha");
  const list = asDocs((data as { documents: unknown }).documents);
  if (list.filter((d) => d.type === type).length >= DOCTOR_DOC_MAX) return fail("demasiados_archivos");
  const id = crypto.randomUUID();
  let path: string;
  try {
    path = await getTenantStorage(c.profile.tenantId).upload(BUCKET, `doctor-docs/${c.doctorId}/${id}-${safeFileName(file.name)}`, await file.arrayBuffer(), { contentType: file.type });
  } catch {
    return fail("error_subir");
  }
  const document: DoctorDoc = { id, type, name: safeFileName(file.name), path, size: file.size, mime: file.type, expires_on: expiresRaw || null, uploaded_at: new Date().toISOString() };
  const { error } = await c.db.from("doctors").update({ documents: [...list, document] as never }).eq("id", c.doctorId);
  if (error) {
    await getTenantStorage(c.profile.tenantId).remove(BUCKET, [path]).catch(() => {});
    return fail("error_guardar");
  }
  revalidatePath("/admin/configuracion");
  return { ok: true, document };
}

export async function setMyDocumentExpiry(id: string, expiresOn: string | null): Promise<Result> {
  const c = await ctx();
  if (!c.doctorId || !UUID.test(id) || (expiresOn !== null && !YMD.test(expiresOn))) return fail("datos_invalidos");
  const { data } = await c.db.from("doctors").select("documents").eq("id", c.doctorId).maybeSingle();
  const list = asDocs((data as { documents: unknown } | null)?.documents);
  if (!list.some((d) => d.id === id)) return fail("no_encontrado");
  const { error } = await c.db.from("doctors").update({ documents: list.map((d) => (d.id === id ? { ...d, expires_on: expiresOn } : d)) as never }).eq("id", c.doctorId);
  if (error) return fail("error_guardar");
  revalidatePath("/admin/configuracion");
  return { ok: true };
}

export async function getMyDocumentUrl(id: string): Promise<Result<{ url: string }>> {
  const c = await ctx();
  if (!c.doctorId || !UUID.test(id)) return fail("no_encontrado");
  const { data } = await c.db.from("doctors").select("documents").eq("id", c.doctorId).maybeSingle();
  const doc = asDocs((data as { documents: unknown } | null)?.documents).find((d) => d.id === id);
  if (!doc) return fail("no_encontrado");
  try {
    return { ok: true, url: await getTenantStorage(c.profile.tenantId).signedUrl(BUCKET, doc.path, 120) };
  } catch {
    return fail("error_url");
  }
}

export async function removeMyDocument(id: string): Promise<Result> {
  const c = await ctx();
  if (!c.doctorId || !UUID.test(id)) return fail("no_encontrado");
  const { data } = await c.db.from("doctors").select("documents").eq("id", c.doctorId).maybeSingle();
  const list = asDocs((data as { documents: unknown } | null)?.documents);
  const doc = list.find((d) => d.id === id);
  if (!doc) return fail("no_encontrado");
  const { error } = await c.db.from("doctors").update({ documents: list.filter((d) => d.id !== id) as never }).eq("id", c.doctorId);
  if (error) return fail("error_guardar");
  await getTenantStorage(c.profile.tenantId).remove(BUCKET, [doc.path]).catch(() => {});
  revalidatePath("/admin/configuracion");
  return { ok: true };
}

/** FormData: title (obligatorio), institution y year (opcionales), file (opcional: PDF/JPG/PNG/WebP, hasta 10 MB). */
export async function addMyCredential(form: FormData): Promise<Result<{ credential: DoctorCredential }>> {
  const c = await ctx();
  if (!c.doctorId) return fail("sin_ficha");
  const title = String(form.get("title") ?? "").trim().slice(0, 200);
  const institution = String(form.get("institution") ?? "").trim().slice(0, 200) || null;
  const yearRaw = String(form.get("year") ?? "").trim();
  const year = yearRaw === "" ? null : Number(yearRaw);
  const file = form.get("file");
  if (!title || (year !== null && (!Number.isInteger(year) || year < 1930 || year > 2100))) return fail("datos_invalidos");
  const hasFile = file instanceof File && file.size > 0;
  if (hasFile && file.size > DOCTOR_DOC_MAX_BYTES) return fail("archivo_grande");
  if (hasFile && !(DOCTOR_DOC_MIMES as readonly string[]).includes(file.type)) return fail("tipo_no_permitido");
  const { data } = await c.db.from("doctors").select("credentials").eq("id", c.doctorId).maybeSingle();
  if (!data) return fail("sin_ficha");
  const list = asCredentials((data as { credentials: unknown }).credentials);
  if (list.length >= CREDENTIAL_MAX) return fail("demasiados_archivos");
  const id = crypto.randomUUID();
  let stored: DoctorCredential["file"] = null;
  if (hasFile) {
    try {
      const path = await getTenantStorage(c.profile.tenantId).upload(BUCKET, `doctor-credentials/${c.doctorId}/${id}-${safeFileName(file.name)}`, await file.arrayBuffer(), { contentType: file.type });
      stored = { path, name: safeFileName(file.name), size: file.size, mime: file.type };
    } catch {
      return fail("error_subir");
    }
  }
  const credential: DoctorCredential = { id, title, institution, year, file: stored, created_at: new Date().toISOString() };
  const { error } = await c.db.from("doctors").update({ credentials: [...list, credential] as never }).eq("id", c.doctorId);
  if (error) {
    if (stored) await getTenantStorage(c.profile.tenantId).remove(BUCKET, [stored.path]).catch(() => {});
    return fail("error_guardar");
  }
  revalidatePath("/admin/configuracion");
  return { ok: true, credential };
}

export async function removeMyCredential(id: string): Promise<Result> {
  const c = await ctx();
  if (!c.doctorId || !UUID.test(id)) return fail("no_encontrado");
  const { data } = await c.db.from("doctors").select("credentials").eq("id", c.doctorId).maybeSingle();
  const list = asCredentials((data as { credentials: unknown } | null)?.credentials);
  const item = list.find((d) => d.id === id);
  if (!item) return fail("no_encontrado");
  const { error } = await c.db.from("doctors").update({ credentials: list.filter((d) => d.id !== id) as never }).eq("id", c.doctorId);
  if (error) return fail("error_guardar");
  if (item.file) await getTenantStorage(c.profile.tenantId).remove(BUCKET, [item.file.path]).catch(() => {});
  revalidatePath("/admin/configuracion");
  return { ok: true };
}

export async function getMyCredentialUrl(id: string): Promise<Result<{ url: string }>> {
  const c = await ctx();
  if (!c.doctorId || !UUID.test(id)) return fail("no_encontrado");
  const { data } = await c.db.from("doctors").select("credentials").eq("id", c.doctorId).maybeSingle();
  const item = asCredentials((data as { credentials: unknown } | null)?.credentials).find((d) => d.id === id);
  if (!item?.file) return fail("no_encontrado");
  try {
    return { ok: true, url: await getTenantStorage(c.profile.tenantId).signedUrl(BUCKET, item.file.path, 120) };
  } catch {
    return fail("error_url");
  }
}
