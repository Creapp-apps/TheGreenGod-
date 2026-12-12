import "server-only";
import type { TenantDb } from "@/lib/tenant/db";

type Who = { id: string; role: string; full_name: string | null; doctor_id: string | null; tenantId: string };

/**
 * El médico ES el usuario: su ficha profesional se crea sola (no hay que vincularla a mano).
 * Si ya tiene, se usa; si dos pedidos corren a la vez gana el primero y el segundo borra la que creó de más.
 */
export async function ensureMyDoctor(profile: Who, db: TenantDb): Promise<string | null> {
  if (profile.doctor_id) return profile.doctor_id;
  if (profile.role !== "medico") return null;
  const { data: created, error } = await db.from("doctors").insert({ full_name: profile.full_name?.trim() || "Médico", active: true, tenant_id: profile.tenantId }).select("id").single();
  if (error || !created) return null;
  const id = (created as { id: string }).id;
  const { data: linked } = await db.from("profiles").update({ doctor_id: id }).eq("id", profile.id).eq("tenant_id", profile.tenantId).is("doctor_id", null).select("id");
  if ((linked ?? []).length === 1) return id;
  await db.from("doctors").delete().eq("id", id).eq("tenant_id", profile.tenantId);
  const { data: again } = await db.from("profiles").select("doctor_id").eq("id", profile.id).maybeSingle();
  return (again as { doctor_id: string | null } | null)?.doctor_id ?? null;
}
