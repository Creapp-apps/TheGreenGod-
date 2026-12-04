import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_TENANT_ID } from "./constants";

export type RequestTenant = { id: string; slug: string; name: string };

/**
 * ONG de la request. Fase 2: siempre The Green God (DEFAULT_TENANT_ID). La Fase 3 lo reemplaza
 * por la resolución por Host (tenant_domains). Exige que la ONG esté `active`.
 * Usa el cliente de plataforma (service_role) a propósito: es un acceso de plataforma, no de una ONG,
 * y todavía no hay sesión ni ONG resuelta cuando se llama.
 */
export async function resolveRequestTenant(): Promise<RequestTenant> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("tenants")
    .select("id, slug, name, status")
    .eq("id", DEFAULT_TENANT_ID)
    .maybeSingle();
  if (error) throw new Error(`resolveRequestTenant: no se pudo leer la ONG (${error.message})`);
  if (!data) throw new Error("resolveRequestTenant: la ONG no existe");
  if (data.status !== "active") throw new Error(`resolveRequestTenant: la ONG no está activa (${data.status})`);
  return { id: data.id, slug: data.slug, name: data.name };
}
