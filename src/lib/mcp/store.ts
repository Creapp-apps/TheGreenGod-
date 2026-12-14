import "server-only";
import { getTenantDb } from "@/lib/tenant/db";
import { DEFAULT_LIMITS } from "./limits";
import { generateToken, hashToken } from "./token";
import type { AuditRow, ConnectionRow, EndReason } from "./types";

// Capa de datos de las conexiones MCP. Toda consulta recibe la ONG explícita y pasa por getTenantDb.
// El token en claro nunca se guarda: solo su hash.

const VENCIDA: EndReason[] = ["inactividad_web", "inactividad_mcp", "vida_maxima"];
const statusFor = (reason: EndReason) => (VENCIDA.includes(reason) ? "vencida" : "revocada");

export async function createPendingConnection(a: { tenantId: string; userId: string; label: string; webSessionId?: string; pendingTtlSec?: number; consentVersion?: string; ip?: string | null; userAgent?: string | null; now?: Date }): Promise<{ id: string; token: string; pendingExpiresAt: string }> {
  const now = a.now ?? new Date();
  const { token, hash } = generateToken();
  const pendingExpiresAt = new Date(now.getTime() + (a.pendingTtlSec ?? DEFAULT_LIMITS.pendingTtlMin * 60) * 1000).toISOString();
  const { data, error } = await getTenantDb(a.tenantId)
    .from("mcp_connections")
    .insert({ user_id: a.userId, ...(a.webSessionId ? { web_session_id: a.webSessionId } : {}), ...(a.consentVersion ? { consent_version: a.consentVersion, auth_ip: a.ip ?? null, auth_user_agent: a.userAgent?.slice(0, 300) ?? null } : {}), label: a.label.trim().slice(0, 60) || "Asistente", token_hash: hash, pending_expires_at: pendingExpiresAt, created_at: now.toISOString() })
    .select("id")
    .single();
  if (error || !data) throw new Error("mcp_create_failed");
  return { id: (data as { id: string }).id, token, pendingExpiresAt };
}

export async function authorizeConnection(a: {
  tenantId: string;
  userId: string;
  id: string;
  consentVersion: string;
  ip: string | null;
  userAgent: string | null;
  webSessionId: string;
  now?: Date;
}): Promise<"ok" | "no_encontrada" | "vencida" | "ya_autorizada"> {
  const now = a.now ?? new Date();
  const db = getTenantDb(a.tenantId);
  const { data } = await db.from("mcp_connections").select("*").eq("id", a.id).eq("user_id", a.userId).maybeSingle();
  const c = data as ConnectionRow | null;
  if (!c) return "no_encontrada";
  if (c.status === "activa") return "ya_autorizada";
  if (c.status !== "pendiente") return "vencida";
  if (Date.parse(c.pending_expires_at) < now.getTime()) {
    await db.from("mcp_connections").update({ status: "vencida", ended_at: now.toISOString(), end_reason: "inactividad_mcp" }).eq("id", a.id).eq("status", "pendiente");
    return "vencida";
  }
  // Condicionada a seguir pendiente: dos autorizaciones a la vez no pasan las dos.
  const { data: done } = await db
    .from("mcp_connections")
    .update({
      status: "activa",
      authorized_at: now.toISOString(),
      consent_version: a.consentVersion,
      auth_ip: a.ip,
      auth_user_agent: a.userAgent?.slice(0, 300) ?? null,
      web_session_id: a.webSessionId,
    })
    .eq("id", a.id)
    .eq("user_id", a.userId)
    .eq("status", "pendiente")
    .select("id");
  if (Array.isArray(done) && done.length === 1) return "ok";
  // Perdió una carrera: se vuelve a leer para no mostrar éxito si la revocaron o venció en el medio.
  const { data: again } = await db.from("mcp_connections").select("*").eq("id", a.id).eq("user_id", a.userId).maybeSingle();
  const now2 = (again as ConnectionRow | null)?.status;
  return now2 === "activa" ? "ya_autorizada" : "vencida";
}

/** Canje de un código OAuth: la conexión pendiente pasa a activa con la credencial nueva. Una sola vez (condicionado a seguir pendiente). */
export async function redeemPending(a: { tenantId: string; id: string; tokenHash: string; now?: Date }): Promise<ConnectionRow | null> {
  const now = a.now ?? new Date();
  const db = getTenantDb(a.tenantId);
  const { data } = await db.from("mcp_connections").select("*").eq("id", a.id).maybeSingle();
  const c = data as ConnectionRow | null;
  if (!c || c.status !== "pendiente" || Date.parse(c.pending_expires_at) < now.getTime()) return null;
  const { data: done } = await db
    .from("mcp_connections")
    .update({ token_hash: a.tokenHash, status: "activa", authorized_at: now.toISOString() })
    .eq("id", a.id)
    .eq("status", "pendiente")
    .select("id");
  return Array.isArray(done) && done.length === 1 ? { ...c, status: "activa" } : null;
}

export async function findConnectionByToken(tenantId: string, token: string): Promise<ConnectionRow | null> {
  const { data } = await getTenantDb(tenantId).from("mcp_connections").select("*").eq("token_hash", hashToken(token)).maybeSingle();
  return (data as ConnectionRow | null) ?? null;
}

/** Suma un pedido a la conexión (lectura y escritura: un pedido perdido en una carrera no es grave). */
export async function touchConnection(a: { tenantId: string; id: string; ip: string | null; client: string | null; now?: Date }): Promise<void> {
  const db = getTenantDb(a.tenantId);
  const { data } = await db.from("mcp_connections").select("request_count").eq("id", a.id).maybeSingle();
  const n = (data as { request_count: number } | null)?.request_count ?? 0;
  await db
    .from("mcp_connections")
    .update({ request_count: n + 1, last_used_at: (a.now ?? new Date()).toISOString(), last_used_ip: a.ip, last_client: a.client?.slice(0, 120) ?? null })
    .eq("id", a.id);
}

function endPatch(reason: EndReason, endedBy: string | null) {
  return { status: statusFor(reason), ended_at: new Date().toISOString(), end_reason: reason, ended_by: endedBy };
}

/** Termina la conexión; si ya estaba terminada no se toca (el primer motivo es el que vale). */
export async function endConnection(a: { tenantId: string; id: string; reason: EndReason; endedBy: string | null }): Promise<void> {
  await getTenantDb(a.tenantId).from("mcp_connections").update(endPatch(a.reason, a.endedBy)).eq("id", a.id).in("status", ["pendiente", "activa"]);
}

export async function endUserConnections(tenantId: string, userId: string, reason: EndReason, endedBy: string | null = null): Promise<number> {
  const { data } = await getTenantDb(tenantId).from("mcp_connections").update(endPatch(reason, endedBy)).eq("user_id", userId).in("status", ["pendiente", "activa"]).select("id");
  return Array.isArray(data) ? data.length : 0;
}

/** Termina solo las conexiones atadas a esa sesión web (la inactividad de un dispositivo no corta las de otro). */
export async function endSessionConnections(tenantId: string, userId: string, sessionId: string, reason: EndReason): Promise<number> {
  const { data } = await getTenantDb(tenantId).from("mcp_connections").update(endPatch(reason, null)).eq("user_id", userId).eq("web_session_id", sessionId).in("status", ["pendiente", "activa"]).select("id");
  return Array.isArray(data) ? data.length : 0;
}

export async function endTenantConnections(tenantId: string, reason: EndReason, endedBy: string | null): Promise<number> {
  const { data } = await getTenantDb(tenantId).from("mcp_connections").update(endPatch(reason, endedBy)).in("status", ["pendiente", "activa"]).select("id");
  return Array.isArray(data) ? data.length : 0;
}

export async function getConnection(tenantId: string, id: string): Promise<ConnectionRow | null> {
  const { data } = await getTenantDb(tenantId).from("mcp_connections").select("*").eq("id", id).maybeSingle();
  return (data as ConnectionRow | null) ?? null;
}

/** Conexiones vivas (pendientes o activas) de la persona: tope para que no se acumulen credenciales. */
export async function countLiveConnections(tenantId: string, userId: string): Promise<number> {
  const { data } = await getTenantDb(tenantId).from("mcp_connections").select("id,status,pending_expires_at").eq("user_id", userId).in("status", ["pendiente", "activa"]);
  const now = Date.now();
  // Una pendiente vencida (que el barrido todavía no cerró) no ocupa lugar.
  return Array.isArray(data) ? (data as { status: string; pending_expires_at: string }[]).filter((c) => c.status === "activa" || Date.parse(c.pending_expires_at) >= now).length : 0;
}

export const MAX_LIVE_CONNECTIONS = 3;

export async function listConnections(tenantId: string, filter: { userId?: string } = {}): Promise<ConnectionRow[]> {
  let q = getTenantDb(tenantId).from("mcp_connections").select("*");
  if (filter.userId) q = q.eq("user_id", filter.userId);
  const { data } = await q.order("created_at", { ascending: false }).limit(200);
  return (Array.isArray(data) ? data : []) as ConnectionRow[];
}

/** Un registro por pedido. Si no se puede escribir, lanza: sin auditoría no se entrega ningún dato. */
export async function recordAudit(e: {
  tenantId: string;
  connectionId: string;
  userId: string;
  tool: string;
  argsSummary: Record<string, unknown>;
  result: "ok" | "denegado" | "error";
  rowCount: number;
  durationMs: number;
  ip: string | null;
  proposalId?: string;
}): Promise<void> {
  const { error } = await getTenantDb(e.tenantId)
    .from("mcp_audit")
    .insert({
      connection_id: e.connectionId,
      user_id: e.userId,
      tool: e.tool,
      args_summary: e.argsSummary as never,
      result: e.result,
      row_count: e.rowCount,
      duration_ms: e.durationMs,
      ip: e.ip,
      proposal_id: e.proposalId ?? null,
    });
  if (error) throw new Error("mcp_audit_failed");
}

export async function listAudit(tenantId: string, f: { userId?: string; tool?: string; result?: string; from?: string; to?: string; limit?: number }): Promise<AuditRow[]> {
  let q = getTenantDb(tenantId).from("mcp_audit").select("*");
  if (f.userId) q = q.eq("user_id", f.userId);
  if (f.tool) q = q.eq("tool", f.tool);
  if (f.result) q = q.eq("result", f.result);
  if (f.from) q = q.gte("at", f.from);
  if (f.to) q = q.lte("at", f.to);
  const { data } = await q.order("at", { ascending: false }).limit(Math.min(f.limit ?? 100, 500));
  return (Array.isArray(data) ? data : []) as AuditRow[];
}

// Solo valores que no pueden ser datos personales: ids, fechas, y palabras clave (estado, paso, rol…). El resto, solo el largo.
const SAFE_STRING = /^(?:[0-9a-f-]{36}|\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?|[a-z_]{1,24})$/;
const SENSITIVE = /dni|documento|diagn|nota|texto|mail|tel|nombre/i;

/** Argumentos de un pedido para la auditoría: claves visibles, valores cortos y sin datos personales. */
export function summarizeArgs(args: unknown): Record<string, unknown> {
  if (!args || typeof args !== "object" || Array.isArray(args)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args as Record<string, unknown>)) {
    if (SENSITIVE.test(k)) out[k] = "[omitido]";
    else if (typeof v === "string") out[k] = SAFE_STRING.test(v) ? v : `[texto, ${v.length} car.]`;
    else if (typeof v === "number" || typeof v === "boolean" || v === null) out[k] = v;
    else out[k] = "[objeto]";
  }
  return out;
}
