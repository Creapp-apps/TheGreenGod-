"use server";

import { revalidatePath } from "next/cache";
import { getTenantDb } from "@/lib/tenant/db";
import { requireAnyPermission } from "@/lib/auth/roles";
import { allowsDoctor, scopeDoctorId } from "@/lib/auth/scope";
import { parseConsultation, type Consultation } from "@/lib/turnos/consultation";
import { controlDateFromChoice } from "@/lib/clinica/logic";
import { getClubTz } from "@/lib/time/zone";
import { todayInTz } from "@/lib/expedientes/dates";
import { importConsultationToAdmission } from "@/lib/turnos/import-consultation";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SaveConsultationResult = { ok: true; imported?: boolean } | { ok: false; error: "no_encontrado" | "no_autorizado" | "datos_invalidos" | "transicion_invalida" | "migracion_pendiente" | "error" };

/**
 * Guarda la consulta del turno. `finish: false` = borrador (se puede seguir después); `finish: true` = exige los pasos obligatorios,
 * marca el turno como atendido y, si la persona ya es socia, vuelca la consulta a su admisión clínica.
 * Solo el turno propio (médico) o cualquiera (presidencia/administración); el turno debe estar confirmado o ya atendido.
 */
export async function saveConsultation(appointmentId: string, values: unknown, finish: boolean): Promise<SaveConsultationResult> {
  const profile = await requireAnyPermission("turnos.todos", "turnos.propios");
  const scope = scopeDoctorId(profile, "turnos");
  const db = getTenantDb(profile.tenantId);
  if (typeof appointmentId !== "string" || !UUID.test(appointmentId)) return { ok: false, error: "no_encontrado" };

  const { data } = await db.from("appointments").select("id,doctor_id,contact_id,member_id,status").eq("id", appointmentId).maybeSingle();
  const appt = data as { id: string; doctor_id: string; contact_id: string; member_id: string | null; status: string } | null;
  if (!appt) return { ok: false, error: "no_encontrado" };
  if (!allowsDoctor(scope, appt.doctor_id)) return { ok: false, error: "no_autorizado" };
  if (appt.status !== "confirmado" && appt.status !== "atendido") return { ok: false, error: "transicion_invalida" };

  const consultation = parseConsultation(values, finish === true);
  if (!consultation) return { ok: false, error: "datos_invalidos" };

  const withControl: Consultation = { ...consultation };
  if (finish) {
    const on = controlDateFromChoice(consultation.values.proximoControl, todayInTz(new Date(), await getClubTz(db)));
    if (on) withControl.controlOn = on;
  }
  const patch: Record<string, unknown> = { consultation: withControl };
  if (finish && appt.status === "confirmado") patch.status = "atendido";
  const { error } = await db.from("appointments").update(patch as never).eq("id", appointmentId);
  if (error) return { ok: false, error: error.code === "42703" ? "migracion_pendiente" : "error" };

  let imported = false;
  if (finish) {
    const { data: m } = appt.member_id
      ? { data: { id: appt.member_id } }
      : await db.from("members").select("id").eq("contact_id", appt.contact_id).maybeSingle();
    const memberId = (m as { id: string } | null)?.id;
    if (memberId) imported = await importConsultationToAdmission(db, profile.tenantId, memberId, appt.contact_id, profile.id);
    if (memberId) revalidatePath(`/admin/socios/${memberId}`);
  }
  revalidatePath("/admin/turnos");
  revalidatePath("/admin/panel-medico");
  return { ok: true, imported };
}
