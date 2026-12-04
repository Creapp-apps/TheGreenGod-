import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { PLATFORM_TENANT_ID } from "./constants";
import { hostConfigFromEnv } from "./host";
import type { ResolvedTenant } from "./host-cache";
import { readSignedTenant, tenantHeaderSecret } from "./signed-header";

/** No se pudo saber de qué ONG es el request. Quien la recibe deniega; nunca cae a otra ONG. */
export class TenantResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenantResolutionError";
  }
}

const PLATFORM_SLUG = "_platform";
const PLATFORM_NAME = "MiONG";

/**
 * ONG del request, leída del header que firmó el proxy y verificada contra el `Host` real.
 * Se llama en cada Server Component, Server Action y route handler: los Server Actions son POST a la ruta
 * donde viven y la guía de Next pide verificar dentro de cada Server Function, no solo en el proxy
 * (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md).
 * `headers()` es async en Next 16 (node_modules/next/dist/docs/01-app/03-api-reference/04-functions/headers.md).
 * `cache()` de React la memoiza solo dentro del mismo request.
 * Falla cerrado: sin secreto, sin firma válida o con host que no coincide → TenantResolutionError.
 * En el host de plataforma devuelve el tenant técnico `_platform`.
 */
export const getTenant = cache(async (): Promise<ResolvedTenant> => {
  const h = await headers();
  let tenant: ResolvedTenant | null;
  let platformHost: string;
  try {
    tenant = readSignedTenant(h, tenantHeaderSecret());
    platformHost = hostConfigFromEnv().platformHost;
  } catch {
    // Falta configuración: se deniega sin dar detalles.
    throw new TenantResolutionError("getTenant: falta configuración de ruteo");
  }
  if (!tenant) throw new TenantResolutionError("getTenant: el request no trae una ONG firmada válida");

  // El tenant de plataforma solo vale en el host de plataforma, y ese host solo admite la plataforma.
  const isPlatformId = tenant.id === PLATFORM_TENANT_ID;
  const isPlatformHost = tenant.host === platformHost;
  if (isPlatformId !== isPlatformHost) throw new TenantResolutionError("getTenant: ONG y host no coinciden");
  if (isPlatformId) return { id: PLATFORM_TENANT_ID, slug: PLATFORM_SLUG, name: PLATFORM_NAME, host: tenant.host };
  return tenant;
});

/** Como getTenant(), pero lanza si el request es del host de plataforma: para lo que exige una ONG real. */
export const getOngTenant = cache(async (): Promise<ResolvedTenant> => {
  const tenant = await getTenant();
  if (tenant.id === PLATFORM_TENANT_ID) throw new TenantResolutionError("getOngTenant: el host de plataforma no es una ONG");
  return tenant;
});
