import type { TenantDb } from "../db";

/**
 * Mocks compartidos de los tests del sitio público: reemplazan getOngTenant()/getTenant() (Host firmado) y
 * getTenantDb (cliente de la ONG) por versiones controladas. Uso en el test:
 *   vi.mock("@/lib/tenant/current", async () => (await import("@/lib/tenant/testing/request-ctx")).currentMock);
 *   vi.mock("@/lib/tenant/db", async (orig) => (await import("@/lib/tenant/testing/request-ctx")).dbMock(await orig()));
 * y en beforeEach `resetReqCtx(db)`. Si el código toca la base sin pasar por getTenantDb (p. ej. un cliente admin
 * sin mockear) el test falla: no hay cliente ni variables de entorno; y `reqCtx.dbIds` registra cada getTenantDb.
 */
export const TENANT_A = "11111111-1111-4111-8111-111111111111";
export const TENANT_B = "22222222-2222-4222-8222-222222222222";

export const reqCtx = {
  /** ONG que devuelve getOngTenant() (la del Host firmado simulado). */
  tenantId: TENANT_A,
  /** Simula "sin header firmado": getOngTenant()/getTenant() lanzan TenantResolutionError. */
  noTenant: false,
  db: null as TenantDb | null,
  /** Ids con los que se llamó a getTenantDb. */
  dbIds: [] as string[],
};

export function resetReqCtx(db: TenantDb | null = null, tenantId: string = TENANT_A): void {
  reqCtx.tenantId = tenantId;
  reqCtx.noTenant = false;
  reqCtx.db = db;
  reqCtx.dbIds = [];
}

class TenantResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenantResolutionError";
  }
}

async function tenant() {
  if (reqCtx.noTenant) throw new TenantResolutionError("sin ONG firmada (simulado)");
  return { id: reqCtx.tenantId, slug: "ong-a", name: "ONG A", host: "ong-a.localhost" };
}

export const currentMock = { getTenant: tenant, getOngTenant: tenant, TenantResolutionError };

export function dbMock<T extends object>(orig: T): T & { getTenantDb: (id: string) => TenantDb } {
  return {
    ...orig,
    getTenantDb: (id: string): TenantDb => {
      reqCtx.dbIds.push(id);
      if (!reqCtx.db) throw new Error("getTenantDb: sin cliente de test");
      if (reqCtx.db.tenantId !== id) throw new Error(`getTenantDb: el test esperaba ${reqCtx.db.tenantId} y llegó ${id}`);
      return reqCtx.db;
    },
  };
}
