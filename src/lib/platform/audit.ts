import "server-only";
import { createPlatformClient } from "@/lib/platform/db";
import type { PlatformRole } from "@/lib/platform/auth";
import { findPiiInMeta, findPiiInText, type SafeMeta } from "./pii";

// Registro de auditoría de plataforma (platform_audit_log, solo agregado, solo service_role). El `meta` no lleva
// emails, teléfonos ni tokens (se rechaza); el motivo se guarda pero NUNCA se escribe en la consola.

export type AuditEntry = {
  /** `"system"`: lo hizo un proceso automático (cron de purga), sin persona. Rol `"ong"`: la persona es de la ONG (p. ej. el Presidente que habilita el soporte). */
  actor: { id: string; role: PlatformRole | "ong" } | "system";
  tenantId?: string;
  action: string;
  reason?: string;
  ip?: string;
  meta?: SafeMeta;
};

const MAX_REASON = 500;

/** Lanza `audit_meta_pii` si alguna clave o valor parece un dato personal o un secreto. */
export function assertAuditMetaSafe(meta: Record<string, unknown> | undefined): void {
  if (findPiiInMeta(meta) !== null) throw new Error("audit_meta_pii");
}

/** Lanza `audit_reason_pii` si el motivo parece traer un email, teléfono, token o DNI (no devuelve el valor). */
export function assertAuditReasonSafe(reason: string | undefined): void {
  if (reason !== undefined && findPiiInText(reason)) throw new Error("audit_reason_pii");
}

/** Agrega una fila al registro. Lanza si el meta no es seguro o si la base falla (el llamador decide qué hacer). */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  if (!entry.action || !entry.action.trim()) throw new Error("audit_invalid");
  assertAuditMetaSafe(entry.meta);
  assertAuditReasonSafe(entry.reason);
  const { error } = await createPlatformClient()
    .from("platform_audit_log")
    .insert({
      actor_id: entry.actor === "system" ? null : entry.actor.id,
      actor_role: entry.actor === "system" ? "system" : entry.actor.role,
      tenant_id: entry.tenantId ?? null,
      action: entry.action.trim(),
      reason: entry.reason?.trim().slice(0, MAX_REASON) || null,
      ip: entry.ip ?? null,
      meta: entry.meta ?? {},
    });
  if (error) {
    // sin el motivo ni el meta: solo el código
    console.error("[auditoria] no se pudo registrar", { action: entry.action, code: error.code });
    throw new Error("audit_failed");
  }
}

export type AuditRow = {
  id: number;
  at: string;
  actorId: string | null;
  actorRole: string | null;
  tenantId: string | null;
  action: string;
  reason: string | null;
  meta: Record<string, unknown>;
};

/** Lectura paginada (más nuevas primero) de la auditoría, global o de una ONG. La IP no se devuelve. */
export async function listAudit(filter: { tenantId?: string; page?: number; pageSize?: number } = {}): Promise<{ rows: AuditRow[]; hasMore: boolean }> {
  const size = Math.min(Math.max(filter.pageSize ?? 50, 1), 200);
  const page = Math.max(filter.page ?? 0, 0);
  let q = createPlatformClient().from("platform_audit_log").select("id, at, actor_id, actor_role, tenant_id, action, reason, meta");
  if (filter.tenantId) q = q.eq("tenant_id", filter.tenantId);
  const { data, error } = await q.order("id", { ascending: false }).range(page * size, page * size + size); // size + 1 filas: la última dice si hay más
  if (error) throw new Error("audit_read_failed");
  const all = (data ?? []).map((r) => ({
    id: Number(r.id),
    at: r.at,
    actorId: r.actor_id,
    actorRole: r.actor_role,
    tenantId: r.tenant_id,
    action: r.action,
    reason: r.reason,
    meta: (r.meta ?? {}) as Record<string, unknown>,
  }));
  return { rows: all.slice(0, size), hasMore: all.length > size };
}
