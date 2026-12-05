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
