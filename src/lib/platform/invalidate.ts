import "server-only";
import { invalidateIntegrationCache } from "@/lib/integrations/service";
import { invalidateActiveCache } from "@/lib/tenant/db";
import { hostCache } from "@/lib/tenant/host-cache";
import { invalidateStorageActiveCache } from "@/lib/tenant/storage";
import { invalidateTenantSiteBase } from "./tenants";

/**
 * ÚNICO punto para olvidar los cachés de proceso de una ONG tras un cambio de estado, plan o dominio:
 * resolución Host -> ONG, "ONG activa" (datos y storage), base pública de enlaces e integraciones.
 * Solo alcanza a ESTE proceso: el resto de las instancias se actualiza por vencimiento (TTL de 10 a 30 s).
 */
export function invalidateTenantCaches(tenantId: string): void {
  hostCache.invalidateTenant(tenantId);
  invalidateActiveCache(tenantId);
  invalidateStorageActiveCache(tenantId);
  invalidateTenantSiteBase(tenantId);
  invalidateIntegrationCache(tenantId);
}
