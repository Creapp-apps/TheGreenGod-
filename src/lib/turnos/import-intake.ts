import type { TenantDb } from "@/lib/tenant/db";
import { parseIntake, type Intake } from "./intake";
import { INTAKE_MARK, intakeToAdmissionNotes } from "./intake-admission";

const NOTES_MAX = 8000;

/** Ficha más reciente que completó esa persona al reservar un turno (null si no hay o la columna aún no existe). */
export async function latestIntake(db: TenantDb, contactId: string): Promise<Intake | null> {
  try {
    const { data, error } = await db
      .from("appointments")
      .select("intake")
      .eq("contact_id", contactId)
      .not("intake", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return null;
    return parseIntake({ consent: true, values: (data as { intake?: { values?: unknown } } | null)?.intake?.values });
  } catch {
    return null;
  }
}

/**
 * Vuelca la ficha del turno a la admisión clínica del socio. Nunca pisa lo que ya escribió el médico: si hay admisión,
 * agrega el bloque al final de las notas (una sola vez). Devuelve true si escribió algo.
 */
export async function importIntakeToAdmission(db: TenantDb, tenantId: string, memberId: string, contactId: string, createdBy?: string | null): Promise<boolean> {
  try {
    const intake = await latestIntake(db, contactId);
    if (!intake) return false;
    const block = intakeToAdmissionNotes(intake);
    const { data: cur } = await db.from("clinical_admissions").select("id,notes").eq("member_id", memberId).maybeSingle();
    const row = cur as { id: string; notes: string | null } | null;
    if (row?.notes?.includes(INTAKE_MARK)) return false;
    const notes = [row?.notes?.trim(), block].filter(Boolean).join("\n\n").slice(0, NOTES_MAX);
    const { error } = row
      ? await db.from("clinical_admissions").update({ notes } as never).eq("id", row.id)
      : await db.from("clinical_admissions").insert({ tenant_id: tenantId, member_id: memberId, notes, created_by: createdBy ?? null } as never);
    return !error;
  } catch {
    return false; // sin detalle: puede traer datos de salud
  }
}
