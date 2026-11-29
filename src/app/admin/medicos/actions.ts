"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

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
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };
  const { error } = await supabase.from("doctors").update(input).eq("id", id);
  if (error) return { ok: false, error: "error_actualizar" };
  revalidate(id);
  return { ok: true };
}

export async function setDoctorActive(id: string, active: boolean): Promise<void> {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.from("doctors").update({ active }).eq("id", id);
  revalidate(id);
}

export async function listDoctors(filter?: {
  active?: boolean;
  q?: string;
}): Promise<DoctorRow[]> {
  const { supabase, user } = await getUser();
  if (!user) return [];
  let query = supabase
    .from("doctors")
    .select("id,full_name,matricula,refeps,especialidad,fee_amount,active")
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
  const { supabase, user } = await getUser();
  if (!user) return null;
  const { data: doc } = await supabase
    .from("doctors")
    .select("id,full_name,matricula,refeps,especialidad,fee_amount,active,notes")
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
  const { user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };
  const { error } = await createAdminClient()
    .from("doctor_time_off")
    .delete()
    .eq("id", timeOffId);
  if (error) return { ok: false, error: "error_licencia" };
  revalidatePath("/admin/medicos");
  revalidatePath("/admin/medicos/[id]", "page");
  return { ok: true };
}
