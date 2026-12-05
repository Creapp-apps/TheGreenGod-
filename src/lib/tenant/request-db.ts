import "server-only";
import { getOngTenant } from "./current";
import { getTenantDb, type TenantDb } from "./db";

/**
 * Cliente de datos de la ONG del Host del request (sitio público y acciones públicas).
 * La ONG sale SOLO de getOngTenant() (header firmado por el proxy); nunca de un parámetro, cookie o cuerpo.
 * Lanza TenantResolutionError si el request no trae una ONG firmada válida (o es el host de plataforma):
 * quien llama deniega y no cae a otra ONG.
 */
export async function requestTenantDb(): Promise<TenantDb> {
  const tenant = await getOngTenant();
  return getTenantDb(tenant.id);
}

/**
 * Para los `catch` de lecturas que degradan a valores por defecto: una denegación de ONG (sin ONG firmada,
 * ONG inactiva) NO se degrada, se vuelve a lanzar. Cualquier otro error sí sigue su camino habitual.
 */
export function rethrowTenantDenial(e: unknown): void {
  if (e instanceof Error && (e.name === "TenantResolutionError" || e.name === "TenantInactiveError")) throw e;
}
