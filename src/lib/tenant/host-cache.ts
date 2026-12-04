// Caché por proceso de la resolución Host → ONG. Cada instancia serverless tiene la suya: la invalidación
// explícita solo alcanza a este proceso; el resto se actualiza por vencimiento (TTL).

export type ResolvedTenant = { id: string; slug: string; name: string; host: string };

export type HostResolution =
  | { kind: "tenant"; tenant: ResolvedTenant }
  | { kind: "platform"; host: string }
  | { kind: "redirect"; location: string }
  | { kind: "not_found" };

export const HOST_CACHE_TTL_MS = 30_000;
export const HOST_CACHE_NEGATIVE_TTL_MS = 5_000;
export const HOST_CACHE_MAX = 1_000;

export interface HostCache {
  get(host: string): HostResolution | undefined;
  set(host: string, r: HostResolution): void;
  invalidateHost(host: string): void;
  invalidateTenant(tenantId: string): void;
  clear(): void;
}

type Entry = { r: HostResolution; expiresAt: number };

export function createHostCache(opts: { ttlMs: number; negativeTtlMs: number; maxEntries: number; now?: () => number }): HostCache {
  const now = opts.now ?? Date.now;
  // Map conserva el orden de inserción: la primera clave es la más vieja.
  const map = new Map<string, Entry>();
  return {
    get(host) {
      const e = map.get(host);
      if (!e) return undefined;
      if (now() >= e.expiresAt) {
        map.delete(host);
        return undefined;
      }
      return e.r;
    },
    set(host, r) {
      map.delete(host); // re-guardar lo vuelve el más nuevo
      const ttl = r.kind === "not_found" ? opts.negativeTtlMs : opts.ttlMs;
      map.set(host, { r, expiresAt: now() + ttl });
      while (map.size > opts.maxEntries) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
      }
    },
    invalidateHost(host) {
      map.delete(host);
    },
    invalidateTenant(tenantId) {
      for (const [host, e] of map) if (e.r.kind === "tenant" && e.r.tenant.id === tenantId) map.delete(host);
    },
    clear() {
      map.clear();
    },
  };
}

/** Instancia del proceso. */
export const hostCache: HostCache = createHostCache({
  ttlMs: HOST_CACHE_TTL_MS,
  negativeTtlMs: HOST_CACHE_NEGATIVE_TTL_MS,
  maxEntries: HOST_CACHE_MAX,
});
