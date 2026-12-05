import { getTenantDb } from "@/lib/tenant/db";
import { getClubTz } from "@/lib/time/zone";
import { todayInTz } from "@/lib/expedientes/dates";
import type { Profile } from "@/lib/auth/roles";
import { profileCompletion, type DoctorDoc } from "./doctor-profile";

export type ProfilePending = { fields: number; docs: number; signature: number; total: number };

/** Lo que le falta al médico para llegar al 100 % del perfil: datos, documentos obligatorios y firma. Otros roles: 0. */
export async function getProfilePending(profile: Profile): Promise<ProfilePending> {
  const none = { fields: 0, docs: 0, signature: 0, total: 0 };
  if (profile.role !== "medico") return none;
  try {
    const db = getTenantDb(profile.tenantId);
    const today = todayInTz(new Date(), await getClubTz());
    const { data } = profile.doctor_id
      ? await db.from("doctors").select("full_name,dni,cuit,birth_date,email,phone,especialidad,degree_title,university,matricula,matricula_jurisdiction,refeps,reprocann_prescriber,documents,signature_path").eq("id", profile.doctor_id).maybeSingle()
      : { data: null };
    const row = (data ?? { full_name: profile.full_name }) as Record<string, unknown>;
    const docs = Array.isArray(row.documents) ? (row.documents as DoctorDoc[]) : [];
    const c = profileCompletion(row, docs, today);
    const signature = row.signature_path ? 0 : 1;
    return { fields: c.missingFields.length, docs: c.missingDocs.length, signature, total: c.missingFields.length + c.missingDocs.length + signature };
  } catch {
    return none; // una alerta falsa es peor que ninguna
  }
}
