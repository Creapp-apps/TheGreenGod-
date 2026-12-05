import "server-only";
import { raiseTenantAlert } from "@/lib/platform/alerts";
import { createPlatformClient } from "@/lib/platform/db";
import { SOFT_RATIO } from "./usage";

// Cupos por ONG: staff (usuarios activos que no son pacientes), socios activos y almacenamiento (bytes en Storage).
// Los topes viven en tenant_limits (null = sin tope) y el uso sale de la RPC quota_usage (T1). Un único hard_block por
// ONG gobierna todos los cupos. El tenantId lo pasa el servidor (sesión / getTenantDb), nunca input del usuario.
// Falla abierto: si la medición falla, no se corta el servicio (igual que usage.ts).

export type QuotaKind = "staff" | "members" | "storage";
export type QuotaLevel = "ok" | "soft" | "hard";
export type QuotaCheck = { level: QuotaLevel; used: number; limit: number | null };

const CODES = { staff: "cupo_staff", members: "cupo_socios", storage: "cupo_almacenamiento" } as const;
export type QuotaCode = (typeof CODES)[QuotaKind];

export class QuotaError extends Error {
  readonly code: QuotaCode;
  constructor(readonly kind: QuotaKind) {
    super(CODES[kind]);
    this.name = "QuotaError";
    this.code = CODES[kind];
  }
}

const STORAGE_TTL_MS = 60_000;
const BYTES_PER_MB = 1024 * 1024;
const storageCache = new Map<string, { bytes: number; until: number }>();

/** Olvida el uso de almacenamiento en caché de esa ONG (subió o borró archivos). Solo este proceso. */
export function invalidateStorageUsage(tenantId: string): void {
  storageCache.delete(tenantId);
}

type Snapshot = { used: Record<QuotaKind, number>; limits: Record<QuotaKind, number | null>; hardBlock: boolean };

/** `kind`: si es almacenamiento y hay uso en caché fresco, no se llama a quota_usage (los topes siempre se leen). */
async function snapshot(tenantId: string, kind?: QuotaKind): Promise<Snapshot> {
  const db = createPlatformClient();
  const hit = kind === "storage" ? storageCache.get(tenantId) : undefined;
  const fresh = hit !== undefined && hit.until > Date.now() ? hit.bytes : null;
  const [usage, lim] = await Promise.all([
    fresh === null ? db.rpc("quota_usage", { p_tenant: tenantId }) : Promise.resolve(null),
    db.from("tenant_limits").select("staff_max, members_max, storage_mb, hard_block").eq("tenant_id", tenantId).maybeSingle(),
  ]);
  if (lim.error) throw new Error(lim.error.message);
  let used: Snapshot["used"] = { staff: 0, members: 0, storage: fresh ?? 0 };
  if (usage) {
    if (usage.error) throw new Error(usage.error.message);
    const u = usage.data?.[0];
    if (!u) throw new Error("respuesta vacía");
    used = { staff: Number(u.staff), members: Number(u.members), storage: Number(u.storage_bytes) };
    storageCache.set(tenantId, { bytes: used.storage, until: Date.now() + STORAGE_TTL_MS });
  }
  const mb = lim.data?.storage_mb;
  return {
    used,
    limits: { staff: lim.data?.staff_max ?? null, members: lim.data?.members_max ?? null, storage: mb == null ? null : mb * BYTES_PER_MB },
    hardBlock: lim.data?.hard_block === true,
  };
}

/**
 * Evalúa si sumar `delta` (filas para staff/socios, bytes para almacenamiento) entra en el cupo. `hard` solo con
 * hard_block activo y el resultado por encima del tope; sin hard_block, pasarse del tope es `soft` (solo avisa).
 * Falla abierto (`ok`, sin tope) con console.error si la lectura falla.
 */
export async function checkQuota(tenantId: string, kind: QuotaKind, delta = 1): Promise<QuotaCheck> {
  try {
    const snap = await snapshot(tenantId, kind);
    const limit = snap.limits[kind];
    const used = snap.used[kind];
    if (limit === null) return { level: "ok", used, limit };
    const projected = used + Math.max(0, delta);
    if (projected > limit && snap.hardBlock) {
      await raiseTenantAlert({ kind: `quota_${kind}_hard`, severity: "critical", tenantId, scope: kind, meta: { used, limit } });
      return { level: "hard", used, limit };
    }
    if (projected >= limit * SOFT_RATIO) {
      await raiseTenantAlert({ kind: `quota_${kind}_soft`, severity: "warning", tenantId, scope: kind, meta: { used, limit } });
      return { level: "soft", used, limit };
    }
    return { level: "ok", used, limit };
  } catch (e) {
    console.error("quota_usage falló (se sigue sin medir)", { tenant_id: tenantId, kind, error: e instanceof Error ? e.message : "desconocido" });
    return { level: "ok", used: 0, limit: null };
  }
}

/** Lanza QuotaError solo con tope duro activo y superado. Llamarla ANTES de escribir. */
export async function assertQuota(tenantId: string, kind: QuotaKind, delta = 1): Promise<void> {
  const r = await checkQuota(tenantId, kind, delta);
  if (r.level === "hard") throw new QuotaError(kind);
}

/** Uso y tope de cada cupo (almacenamiento en bytes). Lanza si la lectura falla: es para mostrar, no para decidir. */
export async function getQuotaSummary(tenantId: string): Promise<Array<{ kind: QuotaKind; used: number; limit: number | null }>> {
  const s = await snapshot(tenantId);
  return (["staff", "members", "storage"] as const).map((kind) => ({ kind, used: s.used[kind], limit: s.limits[kind] }));
}

/** Mensajes es-AR para el usuario de la ONG. */
export const QUOTA_MESSAGES: Record<QuotaCode, string> = {
  cupo_staff: "Llegaste al cupo de usuarios de tu plan. Pedí una ampliación a MiONG.",
  cupo_socios: "Llegaste al cupo de socios de tu plan. Pedí una ampliación a MiONG.",
  cupo_almacenamiento: "Llegaste al cupo de almacenamiento de tu plan. Pedí una ampliación a MiONG.",
};

/** Cupos al 80 % o más, con el texto para el Presidente (solo lectura; no levanta alertas). Falla abierto: sin datos, lista vacía. */
export async function getQuotaNotices(tenantId: string): Promise<Array<{ kind: QuotaKind; full: boolean; text: string }>> {
  try {
    const NAMES: Record<QuotaKind, string> = { staff: "usuarios", members: "socios", storage: "almacenamiento" };
    return (await getQuotaSummary(tenantId))
      .filter((q) => q.limit !== null && q.limit > 0 && q.used >= q.limit * SOFT_RATIO)
      .map((q) => {
        const full = q.used >= (q.limit as number);
        return {
          kind: q.kind,
          full,
          text: full
            ? `Llegaste al cupo de ${NAMES[q.kind]} de tu plan. Pedí una ampliación a MiONG.`
            : `Estás cerca del cupo de ${NAMES[q.kind]} de tu plan (más del 80 %). Si lo necesitás, pedí una ampliación a MiONG.`,
        };
      });
  } catch (e) {
    console.error("cupos: no se pudo leer el consumo para el aviso", { tenant_id: tenantId, error: e instanceof Error ? e.message : "desconocido" });
    return [];
  }
}
