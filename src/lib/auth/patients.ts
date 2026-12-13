import type { TenantDb } from "@/lib/tenant/db";

type Db = Pick<TenantDb, "from">;

/** Contactos que son "pacientes" de un médico: tienen un turno o un expediente asignado a él. */
export async function patientContactIds(db: Db, doctorId: string): Promise<Set<string>> {
  const [appts, cases, treated] = await Promise.all([
    db.from("appointments").select("contact_id").eq("doctor_id", doctorId),
    db.from("reprocann_cases").select("contact_id").eq("doctor_id", doctorId),
    // Socios que le asignaron como médico tratante (sin la migración 0076 esta consulta falla y simplemente no suma).
    db.from("members").select("contact_id").eq("treating_doctor_id", doctorId),
  ]);
  const ids = new Set<string>();
  for (const r of [...((appts.data ?? []) as { contact_id: string }[]), ...((cases.data ?? []) as { contact_id: string }[]), ...(Array.isArray(treated.data) ? (treated.data as { contact_id: string }[]) : [])]) {
    if (r.contact_id) ids.add(r.contact_id);
  }
  // Pacientes que le trasladaron a otro médico (renuncia, baja): los delegó por completo y no los vuelve a ver.
  if (ids.size > 0) {
    // Sin la migración 0079 la columna no existe: la consulta falla, `data` no es una lista y no se quita a nadie.
    const { data: gone } = await db.from("members").select("contact_id,delegated_doctor_ids");
    if (Array.isArray(gone)) for (const r of gone as { contact_id: string; delegated_doctor_ids: string[] | null }[]) if (r.delegated_doctor_ids?.includes(doctorId)) ids.delete(r.contact_id);
  }
  return ids;
}
