import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";

/**
 * Cliente de plataforma: saltea RLS con service_role.
 * Es el ÚNICO lugar de la app que lee SUPABASE_SERVICE_ROLE_KEY (§6.3.3).
 * Solo lo pueden importar los archivos de la lista blanca (src/lib/platform/allowlist.ts);
 * el test de AST rompe ante cualquier uso nuevo. Para datos de una ONG se usa getTenantDb.
 */
export function createPlatformClient(): SupabaseClient<Database> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url) throw new Error("Falta NEXT_PUBLIC_SUPABASE_URL");
  if (!serviceKey) throw new Error("Falta SUPABASE_SERVICE_ROLE_KEY");
  return createClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
