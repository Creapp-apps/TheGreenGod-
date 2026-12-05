"use server";

import { revalidatePath } from "next/cache";
import { requirePermission, type Profile } from "@/lib/auth/roles";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { getClubTz } from "@/lib/time/zone";
import { todayInTz } from "@/lib/expedientes/dates";
import { safeFileName } from "@/lib/clinica/logic";
import {
  DOCTOR_DOC_MAX,
  DOCTOR_DOC_MAX_BYTES,
  DOCTOR_DOC_MIMES,
  DOC_TYPE_KEYS,
  doctorProfileSchema,
  profileCompletion,
  type Completion,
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
  "id,full_name,dni,cuit,birth_date,email,phone,address,city,province,especialidad,degree_title,university,graduation_year,matricula,matricula_jurisdiction,refeps,reprocann_prescriber,bio,documents,signature_path";

export type MyProfile = {
  hasDoctor: boolean;
  profile: Record<string, string | number | null>;
  documents: DoctorDoc[];
  hasSignature: boolean;
  completion: Completion;
};

/**
 * El médico ES el usuario: su ficha profesional se crea sola la primera vez (no hay que vincularla a mano).
 * Si ya tiene, se usa; si dos pedidos corren a la vez gana el primero y el segundo borra la que creó de más.
 */
async function ensureMyDoctor(profile: Profile, db: TenantDb): Promise<string | null> {
  if (profile.doctor_id) return profile.doctor_id;
  if (profile.role !== "medico") return null;
  const { data: created, error } = await db.from("doctors").insert({ full_name: profile.full_name?.trim() || "Médico", active: true, tenant_id: profile.tenantId }).select("id").single();
  if (error || !created) return null;
  const id = (created as { id: string }).id;
  const { data: linked } = await db.from("profiles").update({ doctor_id: id }).eq("id", profile.id).eq("tenant_id", profile.tenantId).is("doctor_id", null).select("id");
  if ((linked ?? []).length === 1) return id;
  await db.from("doctors").delete().eq("id", id).eq("tenant_id", profile.tenantId);
  const { data: again } = await db.from("profiles").select("doctor_id").eq("id", profile.id).maybeSingle();
  return (again as { doctor_id: string | null } | null)?.doctor_id ?? null;
}

async function ctx() {
  const profile = await requirePermission("clinica.escribir");
  const db = getTenantDb(profile.tenantId);
  return { profile, db, doctorId: await ensureMyDoctor(profile, db) };
}

const asDocs = (v: unknown): DoctorDoc[] => (Array.isArray(v) ? (v as DoctorDoc[]).filter((d) => d && typeof d.id === "string" && typeof d.path === "string") : []);

export async function getMyProfile(): Promise<MyProfile> {
  const c = await ctx();
  const today = todayInTz(new Date(), await getClubTz());
  if (!c.doctorId) return { hasDoctor: false, profile: {}, documents: [], hasSignature: false, completion: profileCompletion({}, [], today) };
  const { data, error } = await c.db.from("doctors").select(COLUMNS).eq("id", c.doctorId).maybeSingle();
  // Un error real (por ejemplo una migración sin aplicar) no se disfraza de "sin ficha".
  if (error) {
    console.error("[configuracion] no se pudo leer la ficha", { code: error.code });
    throw new Error("No se pudo leer tu perfil profesional.");
  }
  const row = (data ?? {}) as Record<string, unknown>;
  const documents = asDocs(row.documents);
  const { documents: _d, signature_path, ...profile } = row;
  void _d;
  return {
    hasDoctor: !!data,
    profile: profile as MyProfile["profile"],
    documents,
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
      address: v.address ?? null,
      city: v.city ?? null,
      province: v.province ?? null,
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
