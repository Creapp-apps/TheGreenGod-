import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { siteBaseUrl, linkBaseFor } from "@/lib/identity/reset";
import { LEGACY_INTEGRATION_TENANT_ID, PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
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
 * 1) su dominio propio verificado y principal (de una ONG activa); 2) `<slug>.<MIONG_ROOT_DOMAIN>` (ONG activa).
 * Falla cerrado: un error de la base, una ONG inactiva o sin slug, o MIONG_ROOT_DOMAIN ausente devuelven null y quien
 * llama OMITE el enlace. SITE_URL (del entorno) solo se usa para la ONG heredada (LEGACY_INTEGRATION_TENANT_ID, cuya
 * URL es SITE_URL) y en desarrollo/test (localhost); nunca para otra ONG en producción. Nunca un literal.
 * `tenantId` sale de la fila que se procesa (conversación del webhook), nunca de input del usuario.
 * Caché de proceso de 30 s por ONG (no guarda los errores de base): un cambio de dominio o de estado tarda hasta 30 s en verse.
 */
export async function getTenantSiteBase(tenantId: string, client?: SupabaseClient<Database>): Promise<string | null> {
  // Con un cliente inyectado (tests) no se usa la caché de proceso.
  const cached = client ? undefined : siteBaseCache.get(tenantId);
  if (cached && Date.now() - cached.at < SITE_BASE_TTL_MS) return cached.value;
  const r = await resolveSiteBase(tenantId, client ?? createPlatformClient());
  if (!client && r.cacheable) siteBaseCache.set(tenantId, { at: Date.now(), value: r.value });
  return r.value;
}

const SITE_BASE_TTL_MS = 30_000;
const siteBaseCache = new Map<string, { at: number; value: string | null }>();
/** Olvida la base pública en caché de esa ONG (cambio de estado o de dominio). Solo este proceso. */
export function invalidateTenantSiteBase(tenantId: string): void {
  siteBaseCache.delete(tenantId);
}
/** Solo para tests. */
export function resetTenantSiteBaseCache(): void {
  siteBaseCache.clear();
}

async function resolveSiteBase(tenantId: string, client: SupabaseClient<Database>): Promise<{ value: string | null; cacheable: boolean }> {
  try {
    const dom = await client
      .from("tenant_domains")
      .select("hostname, tenants!inner(status)")
      .eq("tenant_id", tenantId)
      .eq("tenants.status", "active")
      .eq("is_primary", true)
      .eq("status", "verified")
      .not("verified_at", "is", null)
      .maybeSingle();
    if (dom.error) throw new Error(dom.error.message);
    if (dom.data?.hostname) return { value: linkBaseFor({ host: dom.data.hostname }), cacheable: true };

    const t = await client.from("tenants").select("slug").eq("id", tenantId).eq("status", "active").maybeSingle();
    if (t.error) throw new Error(t.error.message);
    if (t.data?.slug) return { value: linkBaseFor({ host: `${t.data.slug}.${hostConfigFromEnv().rootDomain}` }), cacheable: true };
  } catch (e) {
    console.error("[site-base] no se pudo resolver el host de la ONG", e instanceof Error ? e.message : "error");
    return { value: envFallback(tenantId), cacheable: false }; // un error de base no se recuerda
  }
  return { value: envFallback(tenantId), cacheable: true };
}

/** SITE_URL solo para la ONG heredada o fuera de producción (ahí siteBaseUrl() da localhost). */
function envFallback(tenantId: string): string | null {
  const dev = process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";
  return tenantId === LEGACY_INTEGRATION_TENANT_ID || dev ? siteBaseUrl() : null;
}
