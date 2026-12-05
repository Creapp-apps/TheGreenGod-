import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createPlatformClient } from "@/lib/platform/db";
import type { Database } from "@/types/database.types";
import { PLATFORM_TENANT_ID } from "./constants";
import { classifyHost, normalizeHost, type HostConfig } from "./host";
import { hostCache, type HostCache, type HostResolution } from "./host-cache";

export type { HostResolution, ResolvedTenant } from "./host-cache";

type TenantRow = { id: string; slug: string; name: string; status: string };
// Estados que se sirven por Host: `active` (el sitio) y `suspended`/`cancelled` (la página de servicio no disponible).
// `provisioning` y cualquier otro quedan como host desconocido: 404 uniforme.
const SERVED_STATUSES = ["active", "suspended", "cancelled"];
const toResolution = (t: TenantRow, host: string): HostResolution => {
  const tenant = { id: t.id, slug: t.slug, name: t.name, host };
  return t.status === "active" ? { kind: "tenant", tenant } : { kind: "inactive", tenant };
};
// Supabase tipa los joins como objeto o arreglo según la relación: se normaliza.
const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/**
 * Resuelve el Host de un request a una ONG, la plataforma, una redirección de slug viejo o not_found.
 * Falla cerrado: un error de la base LANZA (nunca cae a otra ONG) y no se guarda en caché.
 * Devuelve la redirección sin path ni query: los agrega el proxy.
 */
export async function resolveHost(
  rawHost: string | null,
  cfg: HostConfig,
  deps: { cache?: HostCache; client?: SupabaseClient<Database> } = {},
): Promise<HostResolution> {
  const host = normalizeHost(rawHost);
  const cls = classifyHost(rawHost, cfg);
  if (!host || cls.kind === "unknown") return { kind: "not_found" };
  if (cls.kind === "platform") return { kind: "platform", host };

  const cache = deps.cache ?? hostCache;
  const hit = cache.get(host);
  if (hit) return hit;

  const client = deps.client ?? createPlatformClient();
  const { result, tenantId } =
    cls.kind === "custom" ? { result: await byCustomDomain(client, cls.hostname, host), tenantId: undefined } : await bySlug(client, cls.slug, host, cfg);
  cache.set(host, result, tenantId);
  return result;
}

async function byCustomDomain(client: SupabaseClient<Database>, hostname: string, host: string): Promise<HostResolution> {
  const { data, error } = await client
    .from("tenant_domains")
    .select("hostname, tenants!inner(id, slug, name, status)")
    .eq("hostname", hostname)
    .not("verified_at", "is", null)
    // misconfigured conserva verified_at (regla de 0038) pero NO resuelve: solo un dominio 'verified' sirve a una ONG
    .eq("status", "verified")
    // activa, suspendida o cancelada: las dos últimas muestran la página de servicio no disponible (503); `provisioning` y el resto, 404
    .in("tenants.status", SERVED_STATUSES)
    .maybeSingle();
  if (error) throw new Error(`resolveHost: ${error.message}`);
  const t = one((data as { tenants?: TenantRow | TenantRow[] } | null)?.tenants);
  if (!t || !SERVED_STATUSES.includes(t.status) || t.id === PLATFORM_TENANT_ID) return { kind: "not_found" };
  return toResolution(t, host);
}

/** Devuelve también la ONG de una redirección, para que la caché la pueda invalidar por ONG. */
async function bySlug(
  client: SupabaseClient<Database>,
  slug: string,
  host: string,
  cfg: HostConfig,
): Promise<{ result: HostResolution; tenantId?: string }> {
  const { data, error } = await client
    .from("tenants")
    .select("id, slug, name, status")
    .eq("slug", slug)
    .in("status", SERVED_STATUSES)
    .neq("id", PLATFORM_TENANT_ID)
    .maybeSingle();
  if (error) throw new Error(`resolveHost: ${error.message}`);
  if (data && SERVED_STATUSES.includes(data.status)) return { result: toResolution(data, host) };

  // Slug viejo: redirige al slug actual de esa ONG, solo si sigue activa.
  const red = await client
    .from("tenant_slug_redirects")
    .select("tenant_id, tenants!inner(slug, status)")
    .eq("old_slug", slug)
    .maybeSingle();
  if (red.error) throw new Error(`resolveHost: ${red.error.message}`);
  const t = one((red.data as { tenants?: Pick<TenantRow, "slug" | "status"> | Pick<TenantRow, "slug" | "status">[] } | null)?.tenants);
  const tenantId = (red.data as { tenant_id?: string } | null)?.tenant_id;
  if (!t || !tenantId || t.status !== "active" || tenantId === PLATFORM_TENANT_ID) return { result: { kind: "not_found" } };
  return { result: { kind: "redirect", location: `https://${t.slug}.${cfg.rootDomain}` }, tenantId };
}
