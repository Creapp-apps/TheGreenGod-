import "server-only";
import { notifyPush } from "@/lib/push/send";
import type { EndReason } from "./types";

// Avisos a la persona dueña de una conexión. Mejor esfuerzo; sin datos de la plataforma en el texto.
const WHY: Record<EndReason, string> = {
  cierre_sesion: "cerraste sesión",
  inactividad_web: "tu sesión del panel estuvo inactiva",
  inactividad_mcp: "el asistente estuvo sin pedidos",
  manual: "la revocaste",
  presidencia: "Presidencia la revocó",
  vida_maxima: "llegó a las 8 horas",
  desactivado: "el MCP o tu cuenta se desactivaron",
};

export async function noticeAuthorized(tenantId: string, userId: string, label: string): Promise<void> {
  await notifyPush(tenantId, "mcp", { title: "Conexión MCP autorizada", body: `Autorizaste la conexión de «${label.slice(0, 40)}». Si no fuiste vos, revocala en la sección MCP.`, url: "/admin/mcp" }, { userIds: [userId] });
}

export async function noticeEnded(tenantId: string, userId: string, label: string, reason: EndReason): Promise<void> {
  // Cerrar sesión o revocarla uno mismo no necesita aviso: ya lo sabe.
  if (reason === "cierre_sesion" || reason === "manual") return;
  await notifyPush(tenantId, "mcp", { title: "Terminó tu conexión MCP", body: `La conexión de «${label.slice(0, 40)}» terminó: ${WHY[reason]}.`, url: "/admin/mcp" }, { userIds: [userId] });
}
