"use server";

import { revalidatePath } from "next/cache";
import { canProfile, requireAnyPermission, requirePermission } from "@/lib/auth/roles";
import { allowsDoctor, scopeDoctorId } from "@/lib/auth/scope";
import { getTenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { QuotaError } from "@/lib/usage/quotas";

export type DoctorInput = {
  full_name: string;
  matricula?: string | null;
  refeps?: string | null;
  especialidad?: string | null;
  fee_amount?: number | null;
  active?: boolean;
  notes?: string | null;
};

export type DoctorRow = {
  id: string;
  full_name: string;
  matricula: string | null;
  refeps: string | null;
  especialidad: string | null;
  fee_amount: number | null;
  active: boolean;
  avatar_url: string | null;
};

export type AvailabilityBlock = {
  weekday: number;
  start_time: string;
  end_time: string;
  slot_minutes: number;
};

export type AvailabilityRow = AvailabilityBlock & {
  id: string;
  active: boolean;
  /** Presente = rango de un día puntual (agenda a medida); null = horario semanal. */
  date: string | null;
};

export type ScheduleModeValue = "semanal" | "mensual";
export type DateRange = { start_time: string; end_time: string; slot_minutes: number };

export type TimeOffInput = {
  date: string;
  start_time?: string | null;
  end_time?: string | null;
  reason?: string | null;
};

export type TimeOffRow = {
  id: string;
  date: string;
  start_time: string | null;
  end_time: string | null;
  reason: string | null;
};

export type DoctorDetail = DoctorRow & {
  notes: string | null;
  schedule_mode: ScheduleModeValue;
  availability: AvailabilityRow[];
  time_off: TimeOffRow[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = { ok: false, error: "no_encontrado" } as const;
const DOCTOR_FIELDS = ["full_name", "matricula", "refeps", "especialidad", "fee_amount", "active", "notes"] as const;

/** Solo las columnas de DoctorInput: un cuerpo con tenant_id/id/etc. no llega a la base. */
function pickDoctorFields(input: Partial<DoctorInput>): Partial<DoctorInput> {
  const out: Record<string, unknown> = {};
  for (const k of DOCTOR_FIELDS) if (k in input) out[k] = (input as Record<string, unknown>)[k];
  return out as Partial<DoctorInput>;
}

function revalidate(doctorId?: string) {
  revalidatePath("/admin/medicos");
  if (doctorId) revalidatePath(`/admin/medicos/${doctorId}`);
  revalidatePath("/admin/medicos/[id]", "page");
}

export async function updateDoctor(
  id: string,
  input: Partial<DoctorInput>,
): Promise<{ ok: boolean; error?: string }> {
  const { tenantId } = await requirePermission("medicos.gestionar");
  if (!UUID.test(id)) return NOT_FOUND;
  const { data, error } = await getTenantDb(tenantId).from("doctors").update(pickDoctorFields(input)).eq("id", id).select("id");
  if (error) return { ok: false, error: "error_actualizar" };
  if (!data?.length) return NOT_FOUND;
  revalidate(id);
  return { ok: true };
}

export async function setDoctorActive(id: string, active: boolean): Promise<void> {
  const { tenantId } = await requirePermission("medicos.gestionar");
  if (!UUID.test(id)) return;
  await getTenantDb(tenantId).from("doctors").update({ active }).eq("id", id);
  revalidate(id);
}

export async function listDoctors(filter?: {
  active?: boolean;
  q?: string;
}): Promise<DoctorRow[]> {
  // Fichas de médicos: quien gestiona, opera turnos/expedientes o edita horarios (el médico las usa para su propia agenda).
  const { tenantId } = await requireAnyPermission("medicos.ver", "turnos.propios", "horarios.propios", "expedientes.propios");
  let query = getTenantDb(tenantId)
    .from("doctors")
    .select("id,full_name,matricula,refeps,especialidad,fee_amount,active,avatar_url")
    .order("full_name", { ascending: true });
  if (filter?.active !== undefined) query = query.eq("active", filter.active);
  // Sanitiza para no romper la sintaxis de or() de PostgREST.
  const q = filter?.q?.trim().replace(/[,()%*]/g, " ");
  if (q) {
    query = query.or(
      `full_name.ilike.%${q}%,especialidad.ilike.%${q}%,refeps.ilike.%${q}%`,
    );
  }
  const { data } = await query;
  return (data ?? []) as DoctorRow[];
}

export async function getDoctor(id: string): Promise<DoctorDetail | null> {
  const profile = await requireAnyPermission("medicos.ver", "horarios.propios");
  // Un médico solo abre su propia ficha.
  if (!canProfile(profile, "medicos.ver") && !allowsDoctor(scopeDoctorId(profile, "horarios"), id)) return null;
  if (!UUID.test(id)) return null;
  const supabase = getTenantDb(profile.tenantId);
  // Si todavía no se aplicó la migración con `schedule_mode`/`date` (42703), se lee sin esas columnas: la agenda
  // semanal sigue funcionando y la pantalla nunca queda trabada por una migración pendiente.
  const BASE = "id,full_name,matricula,refeps,especialidad,fee_amount,active,notes,avatar_url";
  let docRes = await supabase.from("doctors").select(`${BASE},schedule_mode`).eq("id", id).maybeSingle();
  if (docRes.error?.code === "42703") docRes = (await supabase.from("doctors").select(BASE).eq("id", id).maybeSingle()) as typeof docRes;
  const doc = docRes.data ? { ...docRes.data, schedule_mode: (docRes.data as { schedule_mode?: string }).schedule_mode ?? "semanal" } : null;
  if (!doc) return null;

  const today = new Date().toISOString().slice(0, 10);
  const loadAvailability = async () => {
    // Select literales (no una función con columnas): el escáner de permisos de tenant_service los lee del código.
    const r = await supabase.from("doctor_availability").select("id,weekday,start_time,end_time,slot_minutes,active,date").eq("doctor_id", id).order("weekday", { ascending: true }).order("start_time", { ascending: true });
    if (r.error?.code !== "42703") return r;
    const legacy = await supabase.from("doctor_availability").select("id,weekday,start_time,end_time,slot_minutes,active").eq("doctor_id", id).order("weekday", { ascending: true }).order("start_time", { ascending: true });
    return { ...legacy, data: ((legacy.data ?? []) as unknown as object[]).map((x) => ({ ...x, date: null })) };
  };
  const [{ data: availability }, { data: timeOff }] = await Promise.all([
    loadAvailability(),
    supabase
      .from("doctor_time_off")
      .select("id,date,start_time,end_time,reason")
      .eq("doctor_id", id)
      .gte("date", today)
      .order("date", { ascending: true }),
  ]);
  return {
    ...(doc as Omit<DoctorDetail, "availability" | "time_off">),
    availability: (availability ?? []) as AvailabilityRow[],
    time_off: (timeOff ?? []) as TimeOffRow[],
  };
}

/**
 * Reemplaza la disponibilidad del médico. RLS no da DELETE a `authenticated`,
 * así que el borrado va por getTenantDb (ONG de la sesión verificada).
 */
export async function setDoctorAvailability(
  doctorId: string,
  blocks: AvailabilityBlock[],
): Promise<{ ok: boolean; error?: string }> {
  const profile = await requireAnyPermission("horarios.todos", "horarios.propios");
  if (!allowsDoctor(scopeDoctorId(profile, "horarios"), doctorId)) return { ok: false, error: "no_autorizado" };
  if (!UUID.test(doctorId)) return NOT_FOUND;

  // Validar ANTES de borrar: sin transacción, un insert fallido dejaría al
  // médico sin disponibilidad.
  const valid = blocks.every(
    (b) =>
      Number.isInteger(b.weekday) &&
      b.weekday >= 0 &&
      b.weekday <= 6 &&
      typeof b.start_time === "string" &&
      typeof b.end_time === "string" &&
      b.start_time < b.end_time &&
      Number.isInteger(b.slot_minutes) &&
      b.slot_minutes > 0,
  );
  if (!valid) return { ok: false, error: "disponibilidad_invalida" };

  const admin = getTenantDb(profile.tenantId);
  // El médico tiene que ser de la ONG de la sesión (si no, no se borra ni se inserta nada).
  const { data: own } = await admin.from("doctors").select("id").eq("id", doctorId).maybeSingle();
  if (!own) return NOT_FOUND;
  const { error: delError } = await admin
    .from("doctor_availability")
    .delete()
    .eq("doctor_id", doctorId)
    .is("date", null); // la agenda a medida (días puntuales) no se toca desde el horario semanal
  if (delError) return { ok: false, error: "error_disponibilidad" };

  if (blocks.length) {
    const { error } = await admin
      .from("doctor_availability")
      .insert(blocks.map((b) => ({ ...b, doctor_id: doctorId })));
    if (error) return { ok: false, error: "error_disponibilidad" };
  }
  revalidate(doctorId);
  return { ok: true };
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Agenda a medida: reemplaza los rangos de UN día puntual. Con rangos, ese día ofrece solo esos (pisa el horario
 * semanal); sin rangos, el día vuelve a regirse por el horario semanal.
 */
export async function setDoctorDateRanges(
  doctorId: string,
  date: string,
  ranges: DateRange[],
): Promise<{ ok: boolean; error?: string }> {
  const profile = await requireAnyPermission("horarios.todos", "horarios.propios");
  if (!allowsDoctor(scopeDoctorId(profile, "horarios"), doctorId)) return { ok: false, error: "no_autorizado" };
  if (!UUID.test(doctorId)) return NOT_FOUND;
  const valid =
    YMD.test(date) &&
    !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) &&
    ranges.length <= 12 &&
    ranges.every(
      (r) =>
        typeof r.start_time === "string" &&
        typeof r.end_time === "string" &&
        r.start_time < r.end_time &&
        Number.isInteger(r.slot_minutes) &&
        r.slot_minutes > 0,
    );
  if (!valid) return { ok: false, error: "disponibilidad_invalida" };

  const admin = getTenantDb(profile.tenantId);
  const { data: own } = await admin.from("doctors").select("id").eq("id", doctorId).maybeSingle();
  if (!own) return NOT_FOUND;
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const { error: delError } = await admin.from("doctor_availability").delete().eq("doctor_id", doctorId).eq("date", date);
  if (delError) return { ok: false, error: "error_disponibilidad" };
  if (ranges.length) {
    const { error } = await admin
      .from("doctor_availability")
      .insert(ranges.map((r) => ({ ...r, doctor_id: doctorId, weekday, date, active: true })));
    if (error) return { ok: false, error: "error_disponibilidad" };
  }
  revalidate(doctorId);
  return { ok: true };
}

/** Elige el modo de la agenda: solo rige uno; los datos del otro se conservan. */
export async function setDoctorScheduleMode(doctorId: string, mode: ScheduleModeValue): Promise<{ ok: boolean; error?: string }> {
  const profile = await requireAnyPermission("horarios.todos", "horarios.propios");
  if (!allowsDoctor(scopeDoctorId(profile, "horarios"), doctorId)) return { ok: false, error: "no_autorizado" };
  if (!UUID.test(doctorId)) return NOT_FOUND;
  if (mode !== "semanal" && mode !== "mensual") return { ok: false, error: "modo_invalido" };
  const { data, error } = await getTenantDb(profile.tenantId).from("doctors").update({ schedule_mode: mode }).eq("id", doctorId).select("id");
  if (error || !data?.length) return { ok: false, error: "error_disponibilidad" };
  revalidate(doctorId);
  return { ok: true };
}

export async function addTimeOff(
  doctorId: string,
  t: TimeOffInput,
): Promise<{ ok: boolean; error?: string }> {
  const profile = await requireAnyPermission("horarios.todos", "horarios.propios");
  if (!allowsDoctor(scopeDoctorId(profile, "horarios"), doctorId)) return { ok: false, error: "no_autorizado" };
  if (!UUID.test(doctorId)) return NOT_FOUND;
  const db = getTenantDb(profile.tenantId);
  const { data: own } = await db.from("doctors").select("id").eq("id", doctorId).maybeSingle();
  if (!own) return NOT_FOUND;
  const { error } = await db.from("doctor_time_off").insert({
    doctor_id: doctorId,
    date: t.date,
    start_time: t.start_time ?? null,
    end_time: t.end_time ?? null,
    reason: t.reason ?? null,
  });
  if (error) return { ok: false, error: "error_licencia" };
  revalidate(doctorId);
  return { ok: true };
}

/** Delete por getTenantDb (RLS sin DELETE para authenticated). */
export async function removeTimeOff(
  timeOffId: string,
): Promise<{ ok: boolean; error?: string }> {
  const profile = await requireAnyPermission("horarios.todos", "horarios.propios");
  const scope = scopeDoctorId(profile, "horarios");
  if (!UUID.test(timeOffId)) return NOT_FOUND;
  const db = getTenantDb(profile.tenantId);
  if (scope !== "all") {
    // El médico solo borra licencias de su ficha: se verifica de quién es la licencia.
    const { data: row } = await db.from("doctor_time_off").select("doctor_id").eq("id", timeOffId).maybeSingle();
    if (!row) return NOT_FOUND;
    if (!allowsDoctor(scope, (row as { doctor_id: string }).doctor_id)) return { ok: false, error: "no_autorizado" };
  }
  const { data, error } = await db.from("doctor_time_off").delete().eq("id", timeOffId).select("id");
  if (error) return { ok: false, error: "error_licencia" };
  if (!data?.length) return NOT_FOUND;
  revalidatePath("/admin/medicos");
  revalidatePath("/admin/medicos/[id]", "page");
  return { ok: true };
}

const PHOTO_BUCKET = "doctor-photos";
const MAX_PHOTO_BYTES = 1_000_000;
// Ruta relativa a la carpeta de la ONG (getTenantStorage le antepone `<ONG>/`).
const photoRel = (doctorId: string) => `${doctorId.toLowerCase()}.webp`;

/** Sube la foto recortada (WebP) y guarda su URL pública. Storage por getTenantStorage (ONG de la sesión). */
export async function uploadDoctorPhoto(
  doctorId: string,
  formData: FormData,
): Promise<{ ok: boolean; url?: string; error?: string }> {
  // El rol de la app se valida ANTES de tocar Storage: la política de storage del rol tenant_service no mira el rol.
  const { tenantId } = await requirePermission("medicos.gestionar");
  const file = formData.get("photo");
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: "foto_invalida" };
  // Bucket público: solo WebP (nunca svg/html), con extensión y contentType fijos.
  if (file.type !== "image/webp") return { ok: false, error: "foto_invalida" };
  if (file.size > MAX_PHOTO_BYTES) return { ok: false, error: "foto_muy_grande" };
  if (!UUID.test(doctorId)) return NOT_FOUND;

  const db = getTenantDb(tenantId);
  const { data: doc } = await db.from("doctors").select("id").eq("id", doctorId).maybeSingle();
  if (!doc) return NOT_FOUND;

  let url: string;
  try {
    const storage = getTenantStorage(tenantId);
    const path = await storage.upload(PHOTO_BUCKET, photoRel(doctorId), file, { contentType: "image/webp", upsert: true, cacheControl: "3600" });
    // Versión en la URL para saltear el caché al cambiar la foto.
    url = `${storage.publicUrl(PHOTO_BUCKET, path)}?v=${Date.now()}`;
  } catch (e) {
    if (e instanceof QuotaError) return { ok: false, error: e.code };
    console.error("[medicos] uploadDoctorPhoto falló", e);
    return { ok: false, error: "error_foto" };
  }
  const { error } = await db.from("doctors").update({ avatar_url: url }).eq("id", doctorId);
  if (error) return { ok: false, error: "error_foto" };
  revalidate(doctorId);
  revalidatePath("/turnos");
  return { ok: true, url };
}

export async function removeDoctorPhoto(doctorId: string): Promise<{ ok: boolean; error?: string }> {
  const { tenantId } = await requirePermission("medicos.gestionar");
  if (!UUID.test(doctorId)) return NOT_FOUND;
  const db = getTenantDb(tenantId);
  const { data: doc } = await db.from("doctors").select("id").eq("id", doctorId).maybeSingle();
  if (!doc) return NOT_FOUND;
  try {
    await getTenantStorage(tenantId).remove(PHOTO_BUCKET, [`${tenantId}/${photoRel(doctorId)}`]);
  } catch (e) {
    console.error("[medicos] removeDoctorPhoto: no se pudo borrar el archivo", e);
  }
  const { error } = await db.from("doctors").update({ avatar_url: null }).eq("id", doctorId);
  if (error) return { ok: false, error: "error_foto" };
  revalidate(doctorId);
  revalidatePath("/turnos");
  return { ok: true };
}

export type DoctorDeleteImpact = {
  full_name: string;
  futureAppointments: number;
  pastAppointments: number;
  cases: number;
};

/** Cuenta lo que se pierde (o desvincula) al eliminar, para mostrarlo en el modal. */
export async function getDoctorDeleteImpact(id: string): Promise<DoctorDeleteImpact | null> {
  const { tenantId } = await requirePermission("medicos.gestionar");
  if (!UUID.test(id)) return null;
  const supabase = getTenantDb(tenantId);
  const { data: doc } = await supabase
    .from("doctors")
    .select("full_name")
    .eq("id", id)
    .maybeSingle();
  if (!doc) return null;
  const nowIso = new Date().toISOString();
  const count = (q: PromiseLike<{ count: number | null }>) => q.then((r) => r.count ?? 0);
  const [future, past, cases] = await Promise.all([
    count(
      supabase
        .from("appointments")
        .select("id", { count: "exact", head: true })
        .eq("doctor_id", id)
        .gte("starts_at", nowIso),
    ),
    count(
      supabase
        .from("appointments")
        .select("id", { count: "exact", head: true })
        .eq("doctor_id", id)
        .lt("starts_at", nowIso),
    ),
    count(
      supabase
        .from("reprocann_cases")
        .select("id", { count: "exact", head: true })
        .eq("doctor_id", id),
    ),
  ]);
  return {
    full_name: (doc as { full_name: string }).full_name,
    futureAppointments: future,
    pastAppointments: past,
    cases,
  };
}

/**
 * Elimina el médico y, por FK cascade, todos sus turnos. Exige reescribir el
 * nombre exacto: la decisión debe ser consciente. Delete vía service_role.
 */
export async function deleteDoctor(
  id: string,
  confirmName: string,
): Promise<{ ok: boolean; error?: string }> {
  const { tenantId } = await requirePermission("medicos.gestionar");
  if (!UUID.test(id)) return NOT_FOUND;
  const db = getTenantDb(tenantId);
  const { data: doc } = await db.from("doctors").select("full_name").eq("id", id).maybeSingle();
  if (!doc) return NOT_FOUND;
  if (confirmName !== (doc as { full_name: string }).full_name) {
    return { ok: false, error: "confirmacion_invalida" };
  }
  const { error } = await db.from("doctors").delete().eq("id", id);
  if (error) return { ok: false, error: "error_eliminar" };
  try {
    await getTenantStorage(tenantId).remove(PHOTO_BUCKET, [`${tenantId}/${photoRel(id)}`]);
  } catch (e) {
    console.error("[medicos] deleteDoctor: no se pudo borrar la foto", e);
  }
  revalidate(id);
  revalidatePath("/admin/turnos");
  revalidatePath("/turnos");
  return { ok: true };
}
