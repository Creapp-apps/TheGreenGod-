import type { ConnectionRow, EndReason, McpLimits } from "./types";

export type Verdict = { ok: true } | { ok: false; reason: EndReason | "pendiente" | "pendiente_vencida" | "ya_terminada" };

const MIN = 60_000;

/**
 * ¿Sigue vigente la conexión? Pura: la ruta MCP la corre en cada pedido (no depende de ningún cron).
 * Precedencia cuando varias vencen a la vez: vida máxima > inactividad web > inactividad MCP.
 */
export function checkConnection(c: ConnectionRow, webLastSeenAt: Date | null, now: Date, limits: McpLimits): Verdict {
  if (c.status === "revocada" || c.status === "vencida") return { ok: false, reason: "ya_terminada" };
  if (c.status === "pendiente") {
    return Date.parse(c.pending_expires_at) < now.getTime() ? { ok: false, reason: "pendiente_vencida" } : { ok: false, reason: "pendiente" };
  }
  const authorizedAt = c.authorized_at ? Date.parse(c.authorized_at) : Date.parse(c.created_at);
  if (now.getTime() - authorizedAt > limits.maxLifeMin * MIN) return { ok: false, reason: "vida_maxima" };
  if (!webLastSeenAt || now.getTime() - webLastSeenAt.getTime() > limits.sessionIdleMin * MIN) return { ok: false, reason: "inactividad_web" };
  const lastUse = c.last_used_at ? Date.parse(c.last_used_at) : authorizedAt;
  if (now.getTime() - lastUse > limits.connectionIdleMin * MIN) return { ok: false, reason: "inactividad_mcp" };
  return { ok: true };
}
