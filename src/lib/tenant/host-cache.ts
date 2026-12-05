// Caché por proceso de la resolución Host → ONG. Cada instancia serverless tiene la suya: la invalidación
// explícita solo alcanza a este proceso; el resto se actualiza por vencimiento (TTL): `tenant` 30 s, `inactive` y
// `not_found` 5 s. Sin infraestructura compartida (sin Redis): la RLS (tenant_is_active) corta los datos al instante en
// todas las instancias, así que el máximo desfase es el del 503/404 de la UI (ver docs/runbooks/plataforma.md).

export type ResolvedTenant = { id: string; slug: string; name: string; host: string };

export type HostResolution =
  | { kind: "tenant"; tenant: ResolvedTenant }
  | { kind: "platform"; host: string }
  | { kind: "redirect"; location: string }
  /** ONG suspendida o cancelada: el proxy muestra la página de servicio no disponible (503). Nunca `provisioning`. */
  | { kind: "inactive"; tenant: ResolvedTenant }
  | { kind: "not_found" };

export const HOST_CACHE_TTL_MS = 30_000;
export const HOST_CACHE_NEGATIVE_TTL_MS = 5_000;
/** ONG suspendida/cancelada: vence rápido para que una reactivación hecha en OTRA instancia se vea en segundos (la RLS ya corta los datos al instante). */
export const HOST_CACHE_INACTIVE_TTL_MS = 5_000;
export const HOST_CACHE_MAX = 1_000;
// Límite propio y menor para not_found: hosts inventados (bots, escaneos) llenan solo este lugar
// y nunca desalojan las ONG reales.
export const HOST_CACHE_NEGATIVE_MAX = 200;

export interface HostCache {
  get(host: string): HostResolution | undefined;
  /** `tenantId`: la ONG de una redirección, para que invalidateTenant también la borre. */
  set(host: string, r: HostResolution, tenantId?: string): void;
  invalidateHost(host: string): void;
  invalidateTenant(tenantId: string): void;
  clear(): void;
}

type Entry = { r: HostResolution; expiresAt: number; tenantId: string | null };

export function createHostCache(opts: {
  ttlMs: number;
  negativeTtlMs: number;
  /** TTL de las entradas `inactive`; por defecto HOST_CACHE_INACTIVE_TTL_MS. */
  inactiveTtlMs?: number;
  maxEntries: number;
  maxNegativeEntries?: number;
  now?: () => number;
}): HostCache {
  const now = opts.now ?? Date.now;
  const inactiveTtl = opts.inactiveTtlMs ?? HOST_CACHE_INACTIVE_TTL_MS;
  const maxNegative = opts.maxNegativeEntries ?? Math.min(HOST_CACHE_NEGATIVE_MAX, opts.maxEntries);
  // Dos mapas: resultados reales y not_found. Map conserva el orden de inserción: la primera clave es la más vieja.
  const real = new Map<string, Entry>();
  const negative = new Map<string, Entry>();

  const trim = (map: Map<string, Entry>, max: number) => {
    while (map.size > max) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  };

  return {
    get(host) {
      const map = real.has(host) ? real : negative;
      const e = map.get(host);
      if (!e) return undefined;
      if (now() >= e.expiresAt) {
        map.delete(host);
        return undefined;
      }
      return e.r;
    },
    set(host, r, tenantId) {
      // re-guardar lo vuelve el más nuevo, y un host vive en un solo mapa
      real.delete(host);
      negative.delete(host);
      if (r.kind === "not_found") {
        negative.set(host, { r, expiresAt: now() + opts.negativeTtlMs, tenantId: null });
        trim(negative, maxNegative);
        return;
      }
      const id = r.kind === "tenant" || r.kind === "inactive" ? r.tenant.id : (tenantId ?? null);
      real.set(host, { r, expiresAt: now() + (r.kind === "inactive" ? inactiveTtl : opts.ttlMs), tenantId: id });
      trim(real, opts.maxEntries);
    },
    invalidateHost(host) {
      real.delete(host);
      negative.delete(host);
    },
    invalidateTenant(tenantId) {
      // borra los hosts de la ONG y sus redirecciones de slug viejo
      for (const [host, e] of real) if (e.tenantId === tenantId) real.delete(host);
      // Los not_found no saben de qué ONG son (un host de una ONG que recién se activó puede estar ahí, 5 s): se vacían
      // todos. Es barato (tope 200, vencen solos) y así una reactivación o un alta se ven al instante en este proceso.
      negative.clear();
    },
    clear() {
      real.clear();
      negative.clear();
    },
  };
}

/**
 * Instancia del proceso. Cuelga de globalThis a propósito: Next empaqueta el proxy y las Server Actions/páginas por separado
 * (cada bundle trae su copia de este módulo), y la invalidación que hace una action (suspender, reactivar, alta, dominio)
 * tiene que llegar al caché que lee el proxy; con una copia por bundle el proxy seguía sirviendo la ONG vieja hasta el TTL
 * (verificado con `next start`: la ONG suspendida respondía 500 en vez de 503 durante hasta 30 s).
 */
const shared = globalThis as typeof globalThis & { __miongHostCache?: HostCache };
export const hostCache: HostCache = (shared.__miongHostCache ??= createHostCache({
  ttlMs: HOST_CACHE_TTL_MS,
  negativeTtlMs: HOST_CACHE_NEGATIVE_TTL_MS,
  inactiveTtlMs: HOST_CACHE_INACTIVE_TTL_MS,
  maxEntries: HOST_CACHE_MAX,
  maxNegativeEntries: HOST_CACHE_NEGATIVE_MAX,
}));
