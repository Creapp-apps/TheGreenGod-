import "server-only";
import { clearActivity, getActivity, touchActivity } from "./activity";
import { getMcpSettings } from "./settings";
import { endUserConnections } from "./store";
import type { EndReason } from "./types";

const TOUCH_EVERY_MS = 20_000;

/**
 * Inactividad de la sesión web, medida en el servidor. Si pasó el límite desde la última actividad: la sesión vence,
 * NO se renueva (un latido tardío no la revive) y se terminan las conexiones MCP de la persona.
 * `touch`: registra esta actividad (como mucho una vez cada 20 s).
 */
export async function checkPanelActivity(a: { tenantId: string; userId: string; sessionId: string | null; touch: boolean; now?: Date }): Promise<{ expired: boolean; sessionIdleMin: number }> {
  const now = a.now ?? new Date();
  const { limits } = await getMcpSettings(a.tenantId);
  if (!a.sessionId) return { expired: false, sessionIdleMin: limits.sessionIdleMin };
  const last = await getActivity(a.tenantId, a.userId, a.sessionId);
  if (!last) {
    await touchActivity({ tenantId: a.tenantId, userId: a.userId, sessionId: a.sessionId, now });
    return { expired: false, sessionIdleMin: limits.sessionIdleMin };
  }
  const idleMs = now.getTime() - last.getTime();
  if (idleMs > limits.sessionIdleMin * 60_000) {
    await endUserConnections(a.tenantId, a.userId, "inactividad_web");
    return { expired: true, sessionIdleMin: limits.sessionIdleMin };
  }
  if (a.touch && idleMs >= TOUCH_EVERY_MS) await touchActivity({ tenantId: a.tenantId, userId: a.userId, sessionId: a.sessionId, now });
  return { expired: false, sessionIdleMin: limits.sessionIdleMin };
}

/** Cierre de sesión (manual o por inactividad): termina las conexiones MCP de la persona y borra el rastro de actividad. */
export async function closePanelSession(a: { tenantId: string; userId: string; sessionId: string | null; reason: EndReason }): Promise<void> {
  await endUserConnections(a.tenantId, a.userId, a.reason);
  if (a.sessionId) await clearActivity(a.tenantId, a.userId, a.sessionId);
}
