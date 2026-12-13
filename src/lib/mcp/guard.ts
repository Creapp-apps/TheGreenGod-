import "server-only";
import { getTenantDb } from "@/lib/tenant/db";
import { toolAllowedFor, ToolDenied, type ToolDef } from "./registry";
import { recordAudit, summarizeArgs, touchConnection } from "./store";
import type { Principal } from "./types";
import { wrapUntrusted } from "./untrusted";

export const MAX_ROWS = 50;
export const MAX_BYTES = 60_000;

/** Registra un pedido que no llega a una herramienta (herramienta inexistente, conexión sin autorizar). Mejor esfuerzo: no hay datos que retener. */
export async function auditOnly(a: { tenantId: string; connectionId: string; userId: string; tool: string; result: "denegado" | "error"; ip: string | null }): Promise<void> {
  try {
    await recordAudit({ tenantId: a.tenantId, connectionId: a.connectionId, userId: a.userId, tool: a.tool.slice(0, 80), argsSummary: {}, result: a.result, rowCount: 0, durationMs: 0, ip: a.ip });
  } catch {
    console.error("[mcp] no se pudo auditar un pedido sin herramienta");
  }
}

export type RunResult = { ok: true; text: string } | { ok: false; text: string };

const NOTE = "\n\nResultado recortado: afiná la búsqueda para ver el resto.";

/**
 * Ejecuta una herramienta con todas las defensas: permiso del rol, validación de entrada, tope de filas y de tamaño,
 * errores sin detalles internos, datos rotulados y auditoría de CADA pedido. Sin auditoría no se entrega ningún dato.
 */
export async function runTool(a: { tool: ToolDef<unknown>; rawInput: unknown; principal: Principal; ip: string | null; client?: string | null }): Promise<RunResult> {
  const started = Date.now();
  const { tool, principal } = a;
  const argsSummary = { ...summarizeArgs(a.rawInput), ...(tool.health ? { _salud: true } : {}) };
  const base = { tenantId: principal.tenantId, connectionId: principal.connectionId, userId: principal.profile.id, tool: tool.name, argsSummary, ip: a.ip };

  const link: { proposalId?: string } = {};
  const finish = async (result: "ok" | "denegado" | "error", rowCount: number, ok: RunResult): Promise<RunResult> => {
    try {
      await touchConnection({ tenantId: principal.tenantId, id: principal.connectionId, ip: a.ip, client: a.client ?? null });
      await recordAudit({ ...base, result, rowCount, durationMs: Date.now() - started, proposalId: link.proposalId });
    } catch {
      return { ok: false, text: "No pudimos completar el pedido." };
    }
    return ok;
  };

  if (!principal.profile.active || !toolAllowedFor(principal.profile.role, tool)) {
    return finish("denegado", 0, { ok: false, text: "No tenés permiso para usar esta herramienta." });
  }
  const parsed = tool.input.safeParse(a.rawInput ?? {});
  if (!parsed.success) {
    const why = parsed.error.issues.map((i) => `${i.path.join(".") || "entrada"}: ${i.message}`).join("; ").slice(0, 300);
    return finish("error", 0, { ok: false, text: `Parámetros inválidos: ${why}` });
  }

  let out: { data: unknown; rowCount: number; proposalId?: string };
  try {
    out = await tool.handler({ principal, db: getTenantDb(principal.tenantId) }, parsed.data);
  } catch (e) {
    if (e instanceof ToolDenied) return finish("denegado", 0, { ok: false, text: "No tenés alcance sobre ese dato." });
    console.error("[mcp] error en herramienta", tool.name);
    return finish("error", 0, { ok: false, text: "No pudimos completar el pedido." });
  }

  link.proposalId = out.proposalId;
  let data = out.data;
  let rowCount = out.rowCount;
  let trimmed = false;
  if (Array.isArray(data) && data.length > MAX_ROWS) {
    data = data.slice(0, MAX_ROWS);
    rowCount = MAX_ROWS;
    trimmed = true;
  }
  let text = wrapUntrusted(tool.name, data);
  if (text.length > MAX_BYTES) {
    // Se recorta el contenido y se vuelve a envolver: la etiqueta de cierre nunca se pierde.
    let cut = JSON.stringify(data).slice(0, MAX_BYTES - 400);
    cut = cut.replace(/\\u?[0-9a-fA-F]{0,3}$|\\$/, "");
    text = wrapUntrusted(tool.name, cut);
    trimmed = true;
  }
  if (trimmed) text += NOTE;
  return finish("ok", rowCount, { ok: true, text });
}
