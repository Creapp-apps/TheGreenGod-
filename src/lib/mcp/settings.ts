import "server-only";
import { getTenantDb } from "@/lib/tenant/db";
import { DEFAULT_LIMITS, clampLimits } from "./limits";
import { endTenantConnections } from "./store";
import type { McpLimits } from "./types";

export type McpSettings = { enabled: boolean; orgNoticeVersion: string | null; limits: McpLimits };

type SettingsRow = { enabled: boolean; org_notice_version: string | null; session_idle_min: number; connection_idle_min: number };

export async function getMcpSettings(tenantId: string): Promise<McpSettings> {
  const { data } = await getTenantDb(tenantId).from("mcp_settings").select("*").eq("tenant_id", tenantId).maybeSingle();
  const r = data as SettingsRow | null;
  if (!r) return { enabled: false, orgNoticeVersion: null, limits: DEFAULT_LIMITS };
  return { enabled: r.enabled, orgNoticeVersion: r.org_notice_version, limits: clampLimits({ sessionIdleMin: r.session_idle_min, connectionIdleMin: r.connection_idle_min }) };
}

/** Activa o apaga el MCP de la ONG. Al apagar, todas las conexiones terminan en el acto. */
export async function setMcpEnabled(a: { tenantId: string; enabled: boolean; userId: string; noticeVersion?: string }): Promise<void> {
  const patch = a.enabled
    ? { enabled: true, enabled_by: a.userId, enabled_at: new Date().toISOString(), org_notice_version: a.noticeVersion ?? null }
    : { enabled: false, enabled_by: a.userId };
  const { error } = await getTenantDb(a.tenantId).from("mcp_settings").upsert({ tenant_id: a.tenantId, ...patch }, { onConflict: "tenant_id" });
  if (error) throw new Error("mcp_settings_failed");
  if (!a.enabled) await endTenantConnections(a.tenantId, "desactivado", a.userId);
}

export async function setLimits(tenantId: string, input: { sessionIdleMin?: number; connectionIdleMin?: number }): Promise<McpLimits> {
  const limits = clampLimits(input);
  const { error } = await getTenantDb(tenantId)
    .from("mcp_settings")
    .upsert({ tenant_id: tenantId, session_idle_min: limits.sessionIdleMin, connection_idle_min: limits.connectionIdleMin }, { onConflict: "tenant_id" });
  if (error) throw new Error("mcp_settings_failed");
  return limits;
}
