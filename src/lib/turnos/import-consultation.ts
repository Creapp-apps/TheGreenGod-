import type { TenantDb } from "@/lib/tenant/db";
import { CONSULT_MARK, consultationToAdmission, parseConsultation, type Consultation } from "./consultation";

const NOTES_MAX = 8000;

/** Última consulta terminada de esa persona (null si no hay o la columna aún no existe). */
export async function latestConsultation(db: TenantDb, contactId: string): Promise<Consultation | null> {
  try {
    const { data, error } = await db
      .from("appointments")
      .select("consultation")
      .eq("contact_id", contactId)
      .not("consultation", "is", null)
      .order("starts_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return null;
    const c = (data as { consultation?: { values?: unknown; at?: string } } | null)?.consultation;
    const parsed = parseConsultation(c?.values, false);
    return parsed ? { ...parsed, at: c?.at ?? parsed.at, done: true } : null;
  } catch {
    return null;
  }
}

/**
 * Vuelca la consulta a la admisión clínica del socio. Nunca pisa lo que ya escribió el médico: completa solo las columnas
 * vacías y agrega el bloque a las notas una sola vez. Devuelve true si escribió algo.
 */
export async function importConsultationToAdmission(db: TenantDb, tenantId: string, memberId: string, contactId: string, createdBy?: string | null): Promise<boolean> {
  try {
    const c = await latestConsultation(db, contactId);
    if (!c) return false;
    const a = consultationToAdmission(c);
    const { data: cur } = await db.from("clinical_admissions").select("id,diagnosis,medications,baseline_qol,baseline_pain_avg,baseline_pain_worst,notes").eq("member_id", memberId).maybeSingle();
    const row = cur as { id: string; diagnosis: string | null; medications: string | null; baseline_qol: number | null; baseline_pain_avg: number | null; baseline_pain_worst: number | null; notes: string | null } | null;
    if (row?.notes?.includes(CONSULT_MARK)) return false;
    const patch = {
      diagnosis: row?.diagnosis ?? a.diagnosis,
      medications: row?.medications ?? a.medications,
      baseline_qol: row?.baseline_qol ?? a.baseline_qol,
      baseline_pain_avg: row?.baseline_pain_avg ?? a.baseline_pain_avg,
      baseline_pain_worst: row?.baseline_pain_worst ?? a.baseline_pain_worst,
      notes: [row?.notes?.trim(), a.notes].filter(Boolean).join("\n\n").slice(0, NOTES_MAX),
    };
    const { error } = row
      ? await db.from("clinical_admissions").update(patch as never).eq("id", row.id)
      : await db.from("clinical_admissions").insert({ tenant_id: tenantId, member_id: memberId, created_by: createdBy ?? null, ...patch } as never);
    return !error;
  } catch {
    return false; // sin detalle: puede traer datos de salud
  }
}
