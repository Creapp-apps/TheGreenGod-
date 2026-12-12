"use server";

import { revalidatePath } from "next/cache";
import { getTenantDb } from "@/lib/tenant/db";
import { requirePermission } from "@/lib/auth/roles";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cambia el médico tratante del socio (`null` = sin asignar). Solo quien edita socios; el médico debe ser de esta ONG. */
export async function setTreatingDoctor(memberId: string, doctorId: string | null): Promise<{ ok: boolean; error?: string }> {
  const { tenantId } = await requirePermission("socios.editar");
  if (typeof memberId !== "string" || !UUID.test(memberId)) return { ok: false, error: "no_encontrado" };
  if (doctorId !== null && (typeof doctorId !== "string" || !UUID.test(doctorId))) return { ok: false, error: "no_encontrado" };
  const db = getTenantDb(tenantId);
  if (doctorId) {
    const { data } = await db.from("doctors").select("id").eq("id", doctorId).maybeSingle();
    if (!data) return { ok: false, error: "no_encontrado" };
  }
  const { error } = await db.from("members").update({ treating_doctor_id: doctorId } as never).eq("id", memberId);
  if (error) return { ok: false, error: error.code === "42703" ? "migracion_pendiente" : "error" };
  revalidatePath(`/admin/socios/${memberId}`);
  revalidatePath("/admin/panel-medico");
  return { ok: true };
}
