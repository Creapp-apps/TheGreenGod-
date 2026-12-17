import "server-only";
import type { getTenantDb } from "@/lib/tenant/db";
import { parsePlans, PLANS_SETTINGS_KEY, type Plan, type StrainRef } from "./plans";

/**
 * Planes de la ONG, ya con sus genéticas. Los guardados antes de que fueran configurables no traen la lista: se resuelve con la regla
 * vieja (`strains.desde_plan`). Sin esa columna (migración 0096 sin aplicar) todas las genéticas cuentan como «para todos los planes».
 */
export async function loadPlans(db: ReturnType<typeof getTenantDb>): Promise<Plan[]> {
  const { data } = await db.from("business_settings").select("value").eq("key", PLANS_SETTINGS_KEY).maybeSingle();
  const value = (data as { value?: unknown } | null)?.value;
  let { data: rows } = await db.from("strains").select("id,desde_plan");
  if (!rows) ({ data: rows } = await db.from("strains").select("id"));
  const strains = ((rows ?? []) as unknown as { id: string; desde_plan?: number | null }[]).map((s): StrainRef => ({ id: s.id, desde_plan: s.desde_plan ?? null }));
  return parsePlans(value, strains);
}
