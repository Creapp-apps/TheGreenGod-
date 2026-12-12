import type { TenantDb } from "@/lib/tenant/db";

/**
 * Médico que atendió a esa persona: el de su último turno atendido o, si no hubo, el del último confirmado.
 * Devuelve null si no hay ninguno.
 */
export async function attendingDoctorId(db: Pick<TenantDb, "from">, contactId: string): Promise<string | null> {
  const { data } = await db
    .from("appointments")
    .select("doctor_id,status,starts_at")
    .eq("contact_id", contactId)
    .in("status", ["atendido", "confirmado"])
    .order("starts_at", { ascending: false })
    .limit(10);
  const rows = (data ?? []) as { doctor_id: string; status: string }[];
  return (rows.find((r) => r.status === "atendido") ?? rows[0])?.doctor_id ?? null;
}

/** Deja al médico que atendió como tratante del socio nuevo. Best effort: sin la columna (migración pendiente) no hace nada. */
export async function assignTreatingDoctor(db: TenantDb, memberId: string, contactId: string): Promise<void> {
  try {
    const doctorId = await attendingDoctorId(db, contactId);
    if (doctorId) await db.from("members").update({ treating_doctor_id: doctorId } as never).eq("id", memberId);
  } catch {
    /* el socio ya existe: asignar el médico es un extra */
  }
}
