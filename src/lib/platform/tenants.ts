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
