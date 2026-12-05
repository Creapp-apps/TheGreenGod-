import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { siteBaseUrl, linkBaseFor } from "@/lib/identity/reset";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { hostConfigFromEnv } from "@/lib/tenant/host";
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

/**
 * Base pública (`https://<host>`) de una ONG para enlaces fuera de un request (bot, webhooks, crons):
 * 1) su dominio propio verificado y principal; 2) `<slug>.<MIONG_ROOT_DOMAIN>`; 3) SITE_URL del entorno.
 * Falla cerrado: si nada alcanza devuelve null y quien llama OMITE el enlace. Nunca un literal de otra ONG.
 * `tenantId` sale de la fila que se procesa (conversación del webhook), nunca de input del usuario. Sin caché.
 */
export async function getTenantSiteBase(tenantId: string, client: SupabaseClient<Database> = createPlatformClient()): Promise<string | null> {
  try {
    const dom = await client
      .from("tenant_domains")
      .select("hostname")
      .eq("tenant_id", tenantId)
      .eq("is_primary", true)
      .eq("status", "verified")
      .not("verified_at", "is", null)
      .maybeSingle();
    if (dom.error) throw new Error(dom.error.message);
    if (dom.data?.hostname) return linkBaseFor({ host: dom.data.hostname });

    const t = await client.from("tenants").select("slug").eq("id", tenantId).eq("status", "active").maybeSingle();
    if (t.error) throw new Error(t.error.message);
    if (t.data?.slug) return linkBaseFor({ host: `${t.data.slug}.${hostConfigFromEnv().rootDomain}` });
  } catch (e) {
    console.error("[site-base] no se pudo resolver el host de la ONG", e instanceof Error ? e.message : "error");
  }
  return siteBaseUrl();
}
