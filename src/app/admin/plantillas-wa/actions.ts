"use server";

import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { parsePlantillas, WA_PLANTILLAS_KEY, type Plantilla } from "@/lib/whatsapp/plantillas";

/** Plantillas de WhatsApp de la ONG, para el modal del botón «Escribirle por WhatsApp». Las ve quien puede escribirle a socios y solicitantes. */
export async function getPlantillasWhatsapp(): Promise<Plantilla[]> {
  const { tenantId } = await requirePermission("socios.editar");
  const { data } = await getTenantDb(tenantId).from("business_settings").select("value").eq("key", WA_PLANTILLAS_KEY).maybeSingle();
  return parsePlantillas((data as { value?: unknown } | null)?.value);
}
