import "server-only";
import type { getTenantDb } from "@/lib/tenant/db";

/**
 * Membresía elegida por el socio (members.membership_plan_slug). Si la columna todavía no existe (migración 0098 sin aplicar) o la lectura
 * falla, `habilitada` es false: el portal no le pide elegir algo que no se podría guardar.
 */
export async function leerMembresia(db: ReturnType<typeof getTenantDb>, memberId: string): Promise<{ habilitada: boolean; slug: string | null }> {
  const { data, error } = await db.from("members").select("membership_plan_slug").eq("id", memberId).maybeSingle();
  if (error) return { habilitada: false, slug: null };
  return { habilitada: true, slug: (data as { membership_plan_slug?: string | null } | null)?.membership_plan_slug ?? null };
}
