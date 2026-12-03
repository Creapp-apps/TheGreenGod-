type Db = {
  from: (t: string) => {
    select: (c: string) => { eq: (col: string, v: string) => PromiseLike<{ data: unknown; error: unknown }> };
  };
};

/** Contactos que son "pacientes" de un médico: tienen un turno o un expediente asignado a él. */
export async function patientContactIds(db: Db, doctorId: string): Promise<Set<string>> {
  const [appts, cases] = await Promise.all([
    db.from("appointments").select("contact_id").eq("doctor_id", doctorId),
    db.from("reprocann_cases").select("contact_id").eq("doctor_id", doctorId),
  ]);
  const ids = new Set<string>();
  for (const r of [...((appts.data ?? []) as { contact_id: string }[]), ...((cases.data ?? []) as { contact_id: string }[])]) {
    if (r.contact_id) ids.add(r.contact_id);
  }
  return ids;
}
