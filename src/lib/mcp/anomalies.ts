import "server-only";
import { getTenantDb } from "@/lib/tenant/db";
import { notifyPush } from "@/lib/push/send";
import { recordAudit } from "./store";

// Actividad inusual de una conexión en una ventana de 10 minutos. Solo avisa (a Presidencia y a la persona dueña):
// cortar una conexión es decisión de una persona. Los umbrales se pasan solo si se SUPERAN (200 no alerta, 201 sí).
export const WINDOW_MIN = 10;
export const DEDUPE_MIN = 30;
export const LIMITS = { pedidos: 200, salud: 30, denegadas: 9 } as const; // denegadas: alerta desde 10

export type AnomalyRule = "pedidos" | "salud" | "denegadas";
export type Alert = { connectionId: string; userId: string; rule: AnomalyRule; count: number };
type Row = { connection_id: string; user_id: string; tool: string; result: string; args_summary: unknown };

const RULE_TEXT: Record<AnomalyRule, string> = {
  pedidos: "más de 200 pedidos en 10 minutos",
  salud: "más de 30 lecturas de datos de salud en 10 minutos",
  denegadas: "10 o más pedidos denegados en 10 minutos",
};

/** Pura: reglas sobre las filas de auditoría de la ventana. Ignora las filas propias del sistema (alertas y decisiones). */
export function evaluate(rows: Row[]): Alert[] {
  const by = new Map<string, { userId: string; pedidos: number; salud: number; denegadas: number }>();
  for (const r of rows) {
    if (r.tool.startsWith("alerta_") || r.tool.startsWith("propuesta_")) continue;
    const c = by.get(r.connection_id) ?? { userId: r.user_id, pedidos: 0, salud: 0, denegadas: 0 };
    c.pedidos++;
    if ((r.args_summary as { _salud?: unknown } | null)?._salud === true) c.salud++;
    if (r.result === "denegado") c.denegadas++;
    by.set(r.connection_id, c);
  }
  const out: Alert[] = [];
  for (const [connectionId, c] of by) {
    for (const rule of ["pedidos", "salud", "denegadas"] as const) if (c[rule] > LIMITS[rule]) out.push({ connectionId, userId: c.userId, rule, count: c[rule] });
  }
  return out;
}

export async function detectAnomalies(tenantId: string, now: Date = new Date()): Promise<Alert[]> {
  const since = new Date(now.getTime() - WINDOW_MIN * 60_000).toISOString();
  const { data } = await getTenantDb(tenantId).from("mcp_audit").select("connection_id,user_id,tool,result,args_summary").gte("at", since).limit(5000);
  return evaluate((Array.isArray(data) ? data : []) as Row[]);
}

/** Detecta, deja constancia en la auditoría (sirve para no repetir el aviso 30 min) y avisa a Presidencia y a la persona. */
export async function raiseAnomalies(tenantId: string, now: Date = new Date()): Promise<number> {
  const alerts = await detectAnomalies(tenantId, now);
  if (alerts.length === 0) return 0;
  const db = getTenantDb(tenantId);
  const since = new Date(now.getTime() - DEDUPE_MIN * 60_000).toISOString();
  const { data: pres } = await db.from("profiles").select("id").eq("role", "presidente").eq("active", true);
  const presidentIds = ((pres ?? []) as { id: string }[]).map((p) => p.id);
  let raised = 0;
  for (const a of alerts) {
    const tool = `alerta_${a.rule}`;
    const { data: prev } = await db.from("mcp_audit").select("id").eq("connection_id", a.connectionId).eq("tool", tool).gte("at", since).limit(1);
    if (Array.isArray(prev) && prev.length > 0) continue;
    try {
      await recordAudit({ tenantId, connectionId: a.connectionId, userId: a.userId, tool, argsSummary: { regla: a.rule, cantidad: a.count }, result: "ok", rowCount: 0, durationMs: 0, ip: null });
    } catch {
      continue; // sin constancia no se avisa (se repetiría cada corrida)
    }
    raised++;
    await notifyPush(tenantId, "mcp", { title: "Actividad inusual de un asistente", body: `Una conexión MCP tuvo ${RULE_TEXT[a.rule]}. Revisala en la sección MCP.`, url: "/admin/mcp", tag: `mcp-${a.connectionId}` }, { userIds: [...new Set([...presidentIds, a.userId])] });
  }
  return raised;
}
