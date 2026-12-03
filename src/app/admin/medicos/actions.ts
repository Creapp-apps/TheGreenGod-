"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canProfile, requireAnyPermission, requirePermission } from "@/lib/auth/roles";
import { allowsDoctor, scopeDoctorId } from "@/lib/auth/scope";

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
};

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
  availability: AvailabilityRow[];
  time_off: TimeOffRow[];
};

async function getUser() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

function revalidate(doctorId?: string) {
  revalidatePath("/admin/medicos");
  if (doctorId) revalidatePath(`/admin/medicos/${doctorId}`);
  revalidatePath("/admin/medicos/[id]", "page");
}

export async function createDoctor(
  input: DoctorInput,
): Promise<{ ok: boolean; doctorId?: string; error?: string }> {
  await requirePermission("medicos.gestionar");
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };
  if (!input.full_name?.trim()) return { ok: false, error: "nombre_requerido" };

  const { data, error } = await supabase
    .from("doctors")
    .insert({ ...input, full_name: input.full_name.trim(), active: input.active ?? true })
    .select("id")
    .single();
  if (error || !data) return { ok: false, error: "error_crear" };
  revalidate();
  return { ok: true, doctorId: (data as { id: string }).id };
}

export async function updateDoctor(
  id: string,
  input: Partial<DoctorInput>,
): Promise<{ ok: boolean; error?: string }> {
  await requirePermission("medicos.gestionar");
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };
  const { error } = await supabase.from("doctors").update(input).eq("id", id);
  if (error) return { ok: false, error: "error_actualizar" };
  revalidate(id);
  return { ok: true };
}

export async function setDoctorActive(id: string, active: boolean): Promise<void> {
  await requirePermission("medicos.gestionar");
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.from("doctors").update({ active }).eq("id", id);
  revalidate(id);
}

export async function listDoctors(filter?: {
  active?: boolean;
  q?: string;
}): Promise<DoctorRow[]> {
  // Fichas de médicos: quien gestiona, opera turnos/expedientes o edita horarios (el médico las usa para su propia agenda).
  await requireAnyPermission("medicos.ver", "turnos.propios", "horarios.propios", "expedientes.propios");
  const { supabase, user } = await getUser();
  if (!user) return [];
  let query = supabase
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
  const { supabase, user } = await getUser();
  if (!user) return null;
  const { data: doc } = await supabase
    .from("doctors")
    .select("id,full_name,matricula,refeps,especialidad,fee_amount,active,notes,avatar_url")
    .eq("id", id)
    .maybeSingle();
  if (!doc) return null;

  const today = new Date().toISOString().slice(0, 10);
  const [{ data: availability }, { data: timeOff }] = await Promise.all([
    supabase
      .from("doctor_availability")
      .select("id,weekday,start_time,end_time,slot_minutes,active")
      .eq("doctor_id", id)
      .order("weekday", { ascending: true })
      .order("start_time", { ascending: true }),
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
 * así que el borrado usa service_role (createAdminClient), igual que el
 * webhook/bot. El usuario staff se valida antes con el cliente de sesión.
 */
export async function setDoctorAvailability(
  doctorId: string,
  blocks: AvailabilityBlock[],
): Promise<{ ok: boolean; error?: string }> {
  const profile = await requireAnyPermission("horarios.todos", "horarios.propios");
  if (!allowsDoctor(scopeDoctorId(profile, "horarios"), doctorId)) return { ok: false, error: "no_autorizado" };
  const { user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };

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

  const admin = createAdminClient();
  const { error: delError } = await admin
    .from("doctor_availability")
    .delete()
    .eq("doctor_id", doctorId);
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

export async function addTimeOff(
  doctorId: string,
  t: TimeOffInput,
): Promise<{ ok: boolean; error?: string }> {
  const profile = await requireAnyPermission("horarios.todos", "horarios.propios");
  if (!allowsDoctor(scopeDoctorId(profile, "horarios"), doctorId)) return { ok: false, error: "no_autorizado" };
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };
  const { error } = await supabase.from("doctor_time_off").insert({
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

/** Delete vía service_role (RLS sin DELETE para authenticated). */
export async function removeTimeOff(
  timeOffId: string,
): Promise<{ ok: boolean; error?: string }> {
  const profile = await requireAnyPermission("horarios.todos", "horarios.propios");
  const scope = scopeDoctorId(profile, "horarios");
  const { user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };
  if (scope !== "all") {
    // El médico solo borra licencias de su ficha: se verifica de quién es la licencia.
    const { data: row } = await createAdminClient().from("doctor_time_off").select("doctor_id").eq("id", timeOffId).maybeSingle();
    if (!row || !allowsDoctor(scope, (row as { doctor_id: string }).doctor_id)) return { ok: false, error: "no_autorizado" };
  }
  const { error } = await createAdminClient()
    .from("doctor_time_off")
    .delete()
    .eq("id", timeOffId);
  if (error) return { ok: false, error: "error_licencia" };
  revalidatePath("/admin/medicos");
  revalidatePath("/admin/medicos/[id]", "page");
  return { ok: true };
}

const PHOTO_BUCKET = "doctor-photos";
const MAX_PHOTO_BYTES = 1_000_000;

/** Sube la foto recortada (WebP) y guarda su URL pública. Service_role: el bucket no tiene policies de escritura. */
export async function uploadDoctorPhoto(
  doctorId: string,
  formData: FormData,
): Promise<{ ok: boolean; url?: string; error?: string }> {
  await requirePermission("medicos.gestionar");
  const { user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };
  const file = formData.get("photo");
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: "foto_invalida" };
  if (file.size > MAX_PHOTO_BYTES) return { ok: false, error: "foto_muy_grande" };

  const admin = createAdminClient();
  const { data: doc } = await admin.from("doctors").select("id").eq("id", doctorId).maybeSingle();
  if (!doc) return { ok: false, error: "medico_inexistente" };

  const path = `${doctorId}.webp`;
  const { error: upError } = await admin.storage
    .from(PHOTO_BUCKET)
    .upload(path, file, { contentType: "image/webp", upsert: true, cacheControl: "3600" });
  if (upError) return { ok: false, error: "error_foto" };

  // Versión en la URL para saltear el caché al cambiar la foto.
  const base = admin.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
  const url = `${base}?v=${Date.now()}`;
  const { error } = await admin.from("doctors").update({ avatar_url: url }).eq("id", doctorId);
  if (error) return { ok: false, error: "error_foto" };
  revalidate(doctorId);
  revalidatePath("/turnos");
  return { ok: true, url };
}

export async function removeDoctorPhoto(doctorId: string): Promise<{ ok: boolean; error?: string }> {
  await requirePermission("medicos.gestionar");
  const { user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };
  const admin = createAdminClient();
  await admin.storage.from(PHOTO_BUCKET).remove([`${doctorId}.webp`]);
  const { error } = await admin.from("doctors").update({ avatar_url: null }).eq("id", doctorId);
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
  await requirePermission("medicos.gestionar");
  const { supabase, user } = await getUser();
  if (!user) return null;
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
  await requirePermission("medicos.gestionar");
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };
  const { data: doc } = await supabase
    .from("doctors")
    .select("full_name")
    .eq("id", id)
    .maybeSingle();
  if (!doc) return { ok: false, error: "medico_inexistente" };
  if (confirmName !== (doc as { full_name: string }).full_name) {
    return { ok: false, error: "confirmacion_invalida" };
  }
  const admin = createAdminClient();
  const { error } = await admin.from("doctors").delete().eq("id", id);
  if (error) return { ok: false, error: "error_eliminar" };
  await admin.storage.from(PHOTO_BUCKET).remove([`${id}.webp`]);
  revalidate(id);
  revalidatePath("/admin/turnos");
  revalidatePath("/turnos");
  return { ok: true };
}
