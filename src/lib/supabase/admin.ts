import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createPlatformClient } from "@/lib/platform/db";

// TEMPORAL: alias de createPlatformClient para los consumidores que todavía no migraron
// (PENDING_MIGRATION en src/lib/platform/allowlist.ts). La Task 18 borra este archivo.
// Se devuelve sin el tipo Database, como antes: tiparlo rompe consumidores que corrige cada
// tarea de migración al pasarse a getTenantDb o a createPlatformClient.
export const createAdminClient = (): SupabaseClient => createPlatformClient() as unknown as SupabaseClient;
