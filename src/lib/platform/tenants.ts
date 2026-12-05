import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { createPlatformClient } from "./db";

/**
 * Ids de las ONG ACTIVAS (excluye el tenant técnico `_platform` y toda ONG que no esté `active`: suspendidas,
 * en alta o canceladas). Es lo único que los crons por ONG leen del cliente de plataforma: después operan cada
 * ONG con getTenantDb(id). Falla cerrado: un error de la base lanza (nunca devuelve una lista parcial).
 */
export async function listActiveTenantIds(client: SupabaseClient<Database> = createPlatformClient()): Promise<string[]> {
  const { data, error } = await client.from("tenants").select("id").eq("status", "active").neq("id", PLATFORM_TENANT_ID).order("id");
  if (error) throw new Error(`listActiveTenantIds: ${error.message}`);
  return (data ?? []).map((t) => t.id).filter((id) => id !== PLATFORM_TENANT_ID);
}

/**
 * Nombre de una ONG (tenants.name) para la marca por defecto cuando la ONG no cargó el suyo (getBrandingForTenant).
 * `tenantId` sale de la sesión verificada o de la fila que se procesa, nunca de input del usuario. Solo lee `name`.
 * Falla cerrado: sin fila o con error, lanza.
 */
export async function getTenantNameById(tenantId: string, client: SupabaseClient<Database> = createPlatformClient()): Promise<string> {
  const { data, error } = await client.from("tenants").select("name").eq("id", tenantId).maybeSingle();
  if (error) throw new Error(`getTenantNameById: ${error.message}`);
  if (!data?.name) throw new Error("getTenantNameById: ONG inexistente");
  return data.name;
}
