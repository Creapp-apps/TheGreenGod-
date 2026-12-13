import "server-only";
import type { ZodType } from "zod";
import { canAny, type Permission, type Role } from "@/lib/auth/permissions";
import { getTenantDb } from "@/lib/tenant/db";
import { EXECUTORS, type ActionId } from "./executors";
import { getActivity } from "./activity";
import { checkConnection } from "./lifecycle";
import { getMcpSettings } from "./settings";
import { getConnection, recordAudit } from "./store";

export type { ActionId } from "./executors";

export const PROPOSAL_TTL_MIN = 10;
export const MAX_PENDING_PROPOSALS = 10;

export type ProposalStatus = "pendiente" | "aprobada" | "rechazada" | "vencida" | "fallida";
export type ProposalRow = {
  id: string;
  tenant_id: string;
  connection_id: string;
  user_id: string;
  action: ActionId;
  args: unknown;
  summary: string;
  status: ProposalStatus;
  created_at: string;
  expires_at: string;
  decided_at: string | null;
  decided_by: string | null;
  result: { ok?: boolean; error?: string } | null;
};

/** JSON con las claves ordenadas: jsonb no conserva el orden y no se puede comparar a ojo. */
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as object).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

export type CreateResult = { ok: true; id: string; duplicate: boolean } | { ok: false; error: "sin_permiso" | "argumentos" | "demasiadas_pendientes" | "error" };

/**
 * Guarda una propuesta pendiente. NO ejecuta nada. El resumen lo arma el servidor (no el asistente) a partir de los datos
 * reales, para que la persona apruebe lo que de verdad va a pasar. Una propuesta idéntica y vigente se reutiliza.
 */
export async function createProposal(a: { tenantId: string; connectionId: string; userId: string; role: Role; action: ActionId; args: unknown; summary: string; now?: Date }): Promise<CreateResult> {
  const ex = EXECUTORS[a.action];
  if (!ex) return { ok: false, error: "argumentos" };
  if (!canAny(a.role, ex.permissions)) return { ok: false, error: "sin_permiso" };
  const parsed = (ex.schema as ZodType<unknown>).safeParse(a.args);
  if (!parsed.success) return { ok: false, error: "argumentos" };
  const now = a.now ?? new Date();
  const db = getTenantDb(a.tenantId);
  const { data: live } = await db.from("mcp_proposals").select("*").eq("user_id", a.userId).eq("status", "pendiente").gt("expires_at", now.toISOString());
  const pend = (Array.isArray(live) ? live : []) as ProposalRow[];
  const same = pend.find((p) => p.action === a.action && stable(p.args) === stable(parsed.data));
  if (same) return { ok: true, id: same.id, duplicate: true };
  if (pend.length >= MAX_PENDING_PROPOSALS) return { ok: false, error: "demasiadas_pendientes" };
  const { data, error } = await db
    .from("mcp_proposals")
    .insert({
      connection_id: a.connectionId,
      user_id: a.userId,
      action: a.action,
      args: parsed.data as never,
      summary: [...a.summary].slice(0, 280).join(""),
      expires_at: new Date(now.getTime() + PROPOSAL_TTL_MIN * 60_000).toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) return { ok: false, error: "error" };
  return { ok: true, id: (data as { id: string }).id, duplicate: false };
}

export type DecideError = "no_encontrada" | "vencida" | "ya_decidida" | "no_es_tuya" | "conexion_terminada" | "sin_permiso";

/**
 * La persona dueña aprueba o rechaza. Solo se llama desde las acciones del panel (con su sesión): ninguna herramienta MCP
 * llega acá. Aprobar reclama la propuesta con un único UPDATE condicionado (dos clics no la ejecutan dos veces) y recién
 * después corre la acción existente, con la identidad de quien aprueba.
 */
export async function decideProposal(a: { tenantId: string; userId: string; role: Role; id: string; approve: boolean; now?: Date }): Promise<{ ok: boolean; error?: DecideError; failed?: boolean }> {
  const now = a.now ?? new Date();
  const db = getTenantDb(a.tenantId);
  const { data } = await db.from("mcp_proposals").select("*").eq("id", a.id).maybeSingle();
  const p = data as ProposalRow | null;
  if (!p) return { ok: false, error: "no_encontrada" };
  if (p.user_id !== a.userId) return { ok: false, error: "no_es_tuya" };
  if (p.status !== "pendiente") return { ok: false, error: "ya_decidida" };
  const stamp = { decided_at: now.toISOString(), decided_by: a.userId };
  if (Date.parse(p.expires_at) < now.getTime()) {
    await db.from("mcp_proposals").update({ status: "vencida", ...stamp }).eq("id", p.id).eq("status", "pendiente");
    return { ok: false, error: "vencida" };
  }
  if (!a.approve) {
    const { data: r } = await db.from("mcp_proposals").update({ status: "rechazada", ...stamp }).eq("id", p.id).eq("status", "pendiente").select("id");
    if (Array.isArray(r) && r.length === 1) {
      await auditDecision(a, p, "rechazada");
      return { ok: true };
    }
    return { ok: false, error: "ya_decidida" };
  }
  const ex = EXECUTORS[p.action];
  // La conexión que la propuso tiene que seguir viva: si se cerró sesión o se revocó, nada se ejecuta.
  const conn = await getConnection(a.tenantId, p.connection_id);
  const { limits } = await getMcpSettings(a.tenantId);
  const webSeen = conn?.web_session_id ? await getActivity(a.tenantId, conn.user_id, conn.web_session_id) : null;
  if (!ex || !conn || !checkConnection(conn, webSeen, now, limits).ok) {
    await db.from("mcp_proposals").update({ status: "vencida", ...stamp }).eq("id", p.id).eq("status", "pendiente");
    return { ok: false, error: "conexion_terminada" };
  }
  if (!canAny(a.role, ex.permissions as Permission[])) return { ok: false, error: "sin_permiso" };
  const parsed = (ex.schema as ZodType<unknown>).safeParse(p.args);
  const { data: claimed } = await db.from("mcp_proposals").update({ status: "aprobada", ...stamp }).eq("id", p.id).eq("status", "pendiente").gt("expires_at", now.toISOString()).select("id");
  if (!Array.isArray(claimed) || claimed.length !== 1) return { ok: false, error: "ya_decidida" };
  let out: { ok: boolean; error?: string };
  try {
    out = parsed.success ? await (ex.run as (a: unknown) => Promise<{ ok: boolean; error?: string }>)(parsed.data) : { ok: false, error: "argumentos" };
  } catch {
    out = { ok: false, error: "error" };
  }
  await db.from("mcp_proposals").update({ status: out.ok ? "aprobada" : "fallida", result: out as never }).eq("id", p.id);
  await auditDecision(a, p, out.ok ? "aprobada" : "fallida");
  return out.ok ? { ok: true } : { ok: true, failed: true };
}

/** La decisión de la persona también queda en la auditoría (mcp_proposals.decided_by se puede editar; esto no). */
async function auditDecision(a: { tenantId: string; userId: string }, p: ProposalRow, result: "aprobada" | "rechazada" | "fallida"): Promise<void> {
  try {
    await recordAudit({ tenantId: a.tenantId, connectionId: p.connection_id, userId: a.userId, tool: `propuesta_${result}`, argsSummary: { accion: p.action }, result: result === "fallida" ? "error" : "ok", rowCount: 0, durationMs: 0, ip: null, proposalId: p.id });
  } catch {
    console.error("[mcp] no se pudo auditar la decisión de una propuesta");
  }
}

export async function listProposals(tenantId: string, userId: string, now: Date = new Date()): Promise<ProposalRow[]> {
  const db = getTenantDb(tenantId);
  // lo vencido sin decidir se marca (así la lista y la base dicen lo mismo)
  await db.from("mcp_proposals").update({ status: "vencida" }).eq("user_id", userId).eq("status", "pendiente").lt("expires_at", now.toISOString());
  const { data } = await db.from("mcp_proposals").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(30);
  return (Array.isArray(data) ? data : []) as ProposalRow[];
}

/** Barrido: marca vencidas las propuestas de la ONG que nadie decidió. */
export async function expireProposals(tenantId: string, now: Date = new Date()): Promise<void> {
  await getTenantDb(tenantId).from("mcp_proposals").update({ status: "vencida" }).eq("status", "pendiente").lt("expires_at", now.toISOString());
}
