import "server-only";
import { createPlatformClient } from "@/lib/platform/db";
import type { PlatformRole } from "@/lib/platform/auth";
import { recordAudit } from "./audit";
import { can } from "./capability-table";
import { findPiiInMeta, type SafeMeta } from "./pii";

// Alertas persistentes de plataforma (platform_alerts). Mientras haya una abierta con el mismo dedupeKey, una alerta
// nueva solo suma al contador; al resolverla, la siguiente abre una fila nueva.

export type AlertSeverity = "info" | "warning" | "critical";
export type RaiseAlert = { kind: string; severity: AlertSeverity; tenantId?: string; dedupeKey: string; meta?: SafeMeta };
export type PlatformAlert = {
  id: number;
  at: string;
  tenantId: string | null;
  kind: string;
  severity: AlertSeverity;
  dedupeKey: string | null;
  count: number;
  lastAt: string;
  resolvedAt: string | null;
  meta: Record<string, unknown>;
};

const MAX_ATTEMPTS = 4;
const UNIQUE_VIOLATION = "23505";

export async function raiseAlert(a: RaiseAlert): Promise<void> {
  if (!a.kind.trim() || !a.dedupeKey.trim()) throw new Error("alert_invalid");
  if (findPiiInMeta(a.meta) !== null) throw new Error("alert_meta_pii");
  const db = createPlatformClient();
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const open = await db.from("platform_alerts").select("id, count").eq("dedupe_key", a.dedupeKey).is("resolved_at", null).maybeSingle();
    if (open.error) throw new Error("alert_failed");
    if (open.data) {
      // optimista: si otro la sumó en el medio, el count ya no coincide y se reintenta
      const upd = await db
        .from("platform_alerts")
        .update({ count: open.data.count + 1, last_at: new Date().toISOString() })
        .eq("id", open.data.id)
        .eq("count", open.data.count)
        .is("resolved_at", null)
        .select("id");
      if (upd.error) throw new Error("alert_failed");
      if (upd.data && upd.data.length > 0) return;
      continue;
    }
    const ins = await db.from("platform_alerts").insert({
      kind: a.kind,
      severity: a.severity,
      tenant_id: a.tenantId ?? null,
      dedupe_key: a.dedupeKey,
      meta: a.meta ?? {},
    });
    if (!ins.error) return;
    if (ins.error.code !== UNIQUE_VIOLATION) throw new Error("alert_failed"); // carrera: otra abrió la misma, se suma
  }
  throw new Error("alert_failed");
}

export async function listAlerts(filter: { open?: boolean; tenantId?: string; limit?: number } = {}): Promise<PlatformAlert[]> {
  let q = createPlatformClient().from("platform_alerts").select("*");
  if (filter.open === true) q = q.is("resolved_at", null);
  if (filter.tenantId) q = q.eq("tenant_id", filter.tenantId);
  const { data, error } = await q.order("last_at", { ascending: false }).limit(Math.min(filter.limit ?? 100, 500));
  if (error) throw new Error("alert_failed");
  return (data ?? []).map((r) => ({
    id: Number(r.id),
    at: r.at,
    tenantId: r.tenant_id,
    kind: r.kind,
    severity: r.severity as AlertSeverity,
    dedupeKey: r.dedupe_key,
    count: r.count,
    lastAt: r.last_at,
    resolvedAt: r.resolved_at,
    meta: (r.meta ?? {}) as Record<string, unknown>,
  }));
}

export async function resolveAlert(id: number, actor: { id: string; role: PlatformRole }): Promise<void> {
  if (!can(actor.role, "alerts:resolve")) throw new Error("forbidden");
  const { data, error } = await createPlatformClient()
    .from("platform_alerts")
    .update({ resolved_at: new Date().toISOString() })
    .eq("id", id)
    .is("resolved_at", null)
    .select("id, tenant_id");
  if (error) throw new Error("alert_failed");
  if (!data || data.length === 0) return; // ya resuelta o inexistente: idempotente
  await recordAudit({ actor, tenantId: data[0].tenant_id ?? undefined, action: "alert.resolve", meta: { alert_id: id } });
}

// ─── Alertas desde el camino principal (webhooks, uso, sesión): nunca lo rompen ─────────────────────────────────────

/** Día de hoy en Buenos Aires (yyyy-mm-dd): el huso con el que se cuenta el uso y se deduplica. */
export const alertDay = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(now);

/** Claves ya levantadas en este proceso en los últimos minutos: evita una consulta a la base por cada evento (p. ej. cada mensaje sobre el 80 %). */
const RAISED_MAX = 500;
/** Vigencia de la memoria: corta, para que un problema que el owner ya resolvió y sigue pasando vuelva a abrir la alerta. */
export const RAISED_TTL_MS = 5 * 60_000;
let raised = new Map<string, number>();
/** Solo para tests. */
export const resetRaisedAlerts = () => {
  raised = new Map();
};

export type TenantAlertInput = {
  kind: string;
  severity: AlertSeverity;
  tenantId: string;
  /** Distingue alertas del mismo tipo y ONG el mismo día (p. ej. la métrica). Sin PII. */
  scope?: string;
  meta?: SafeMeta;
};

/**
 * Levanta una alerta de una ONG con dedupe por tipo + ONG + día (`<kind>:<tenant>:<yyyy-mm-dd>[:<scope>]`) y NUNCA lanza:
 * si falla (base caída, meta rechazado) solo registra el error, sin secretos ni datos del evento. Quien llama sigue su camino.
 * Un mismo proceso no vuelve a consultar la base por una clave que ya levantó hoy (el contador exacto vive en la base).
 */
export async function raiseTenantAlert(a: TenantAlertInput): Promise<void> {
  try {
    const day = alertDay();
    const key = `${a.kind}:${a.tenantId}:${day}${a.scope ? `:${a.scope}` : ""}`;
    if ((raised.get(key) ?? 0) > Date.now()) return;
    await raiseAlert({ kind: a.kind, severity: a.severity, tenantId: a.tenantId, dedupeKey: key, meta: a.meta });
    if (raised.size >= RAISED_MAX) raised.clear();
    raised.set(key, Date.now() + RAISED_TTL_MS);
  } catch (e) {
    // Solo un código fijo (los de raiseAlert empiezan con `alert_`): el mensaje de otros errores puede traer cadenas de conexión o claves.
    const code = e instanceof Error && /^alert_[a-z_]+$/.test(e.message) ? e.message : "error";
    console.error("[alertas] no se pudo levantar una alerta", { kind: a.kind, code });
  }
}
