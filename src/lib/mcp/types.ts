import type { Profile } from "@/lib/auth/roles";

export type ConnectionStatus = "pendiente" | "activa" | "revocada" | "vencida";
export type EndReason = "cierre_sesion" | "inactividad_web" | "inactividad_mcp" | "manual" | "presidencia" | "vida_maxima" | "desactivado";

export type McpLimits = { sessionIdleMin: number; connectionIdleMin: number; maxLifeMin: number; pendingTtlMin: number };

export type ConnectionRow = {
  id: string;
  tenant_id: string;
  user_id: string;
  label: string;
  status: ConnectionStatus;
  token_hash: string;
  created_at: string;
  pending_expires_at: string;
  authorized_at: string | null;
  consent_version: string | null;
  auth_ip: string | null;
  auth_user_agent: string | null;
  web_session_id: string | null;
  last_used_at: string | null;
  last_used_ip: string | null;
  last_client: string | null;
  request_count: number;
  ended_at: string | null;
  end_reason: EndReason | null;
  ended_by: string | null;
};

export type AuditRow = {
  id: string;
  connection_id: string;
  user_id: string;
  tool: string;
  args_summary: Record<string, unknown>;
  result: "ok" | "denegado" | "error";
  row_count: number;
  duration_ms: number;
  ip: string | null;
  proposal_id: string | null;
  at: string;
};

/** Quién está detrás de un pedido MCP: la ONG, la conexión y el perfil (rol y alcance) de la persona. */
export type Principal = { tenantId: string; connectionId: string; profile: Profile };
