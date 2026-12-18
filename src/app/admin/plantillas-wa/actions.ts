"use server";

import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { parsePlans, PLANS_SETTINGS_KEY } from "@/lib/paciente/plans";
import { parsePlantillas, WA_PLANTILLAS_KEY, type Plantilla } from "@/lib/whatsapp/plantillas";
import { plantillasBase } from "@/lib/whatsapp/plantillas-base";

/** Las de la ONG (si cargó propias) y después las que vienen armadas: cómo funciona y las membresías de Ajustes → Planes. */
async function cargarPlantillas(tenantId: string): Promise<Plantilla[]> {
  const db = getTenantDb(tenantId);
  const [saved, planes] = await Promise.all([
    db.from("business_settings").select("value").eq("key", WA_PLANTILLAS_KEY).maybeSingle(),
    // Si esta lectura falla, quedan las demás: las membresías son un extra.
    Promise.resolve(db.from("business_settings").select("value").eq("key", PLANS_SETTINGS_KEY).maybeSingle()).catch(() => null),
  ]);
  const propias = parsePlantillas((saved.data as { value?: unknown } | null)?.value);
  return [...propias, ...plantillasBase(parsePlans((planes?.data as { value?: unknown } | null)?.value))];
}

/** Plantillas de WhatsApp de la ONG, para el modal del botón «Escribirle por WhatsApp». Las ve quien puede escribirle a socios y solicitantes. */
export async function getPlantillasWhatsapp(): Promise<Plantilla[]> {
  const { tenantId } = await requirePermission("socios.editar");
  return cargarPlantillas(tenantId);
}

/** Plantillas para responder desde la bandeja: las ve quien tiene acceso a los chats (no hace falta poder editar socios). */
export async function getPlantillasBandeja(): Promise<Plantilla[]> {
  const { tenantId } = await requirePermission("bandeja");
  return cargarPlantillas(tenantId);
}
