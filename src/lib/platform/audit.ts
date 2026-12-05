import "server-only";
import { createPlatformClient } from "@/lib/platform/db";
import type { PlatformRole } from "@/lib/platform/auth";
import { findPiiInMeta, type SafeMeta } from "./pii";

// Registro de auditoría de plataforma (platform_audit_log, solo agregado, solo service_role). El `meta` no lleva
// emails, teléfonos ni tokens (se rechaza); el motivo se guarda pero NUNCA se escribe en la consola.

export type AuditEntry = {
  /** `"system"`: lo hizo un proceso automático (cron de purga), sin persona. */
  actor: { id: string; role: PlatformRole } | "system";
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

/** Agrega una fila al registro. Lanza si el meta no es seguro o si la base falla (el llamador decide qué hacer). */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  if (!entry.action || !entry.action.trim()) throw new Error("audit_invalid");
  assertAuditMetaSafe(entry.meta);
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
