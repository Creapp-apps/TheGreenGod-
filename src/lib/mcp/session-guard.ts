import "server-only";
import { clearActivity, getActivity, touchActivity } from "./activity";
import { getMcpSettings } from "./settings";
import { endSessionConnections, endUserConnections } from "./store";
import type { EndReason } from "./types";

const TOUCH_EVERY_MS = 20_000;

/**
 * Inactividad de la sesión web, medida en el servidor. Si pasó el límite desde la última actividad: la sesión vence,
 * NO se renueva (un latido tardío no la revive) y se terminan las conexiones MCP de la persona.
 * `touch`: registra esta actividad (como mucho una vez cada 20 s).
 */
export async function checkPanelActivity(a: { tenantId: string; userId: string; sessionId: string | null; touch: boolean; /** Pedido desde un celular: no vence por inactividad (el cierre apagaba las notificaciones). */ mobile?: boolean; now?: Date }): Promise<{ expired: boolean; sessionIdleMin: number }> {
  const now = a.now ?? new Date();
  const { limits } = await getMcpSettings(a.tenantId);
  if (!a.sessionId) return { expired: false, sessionIdleMin: limits.sessionIdleMin };
  const last = await getActivity(a.tenantId, a.userId, a.sessionId);
  if (!last) {
    await touchActivity({ tenantId: a.tenantId, userId: a.userId, sessionId: a.sessionId, now });
    return { expired: false, sessionIdleMin: limits.sessionIdleMin };
  }
  const idleMs = now.getTime() - last.getTime();
  if (a.mobile) {
    // Celular: la sesión no se cierra por inactividad (ni se cortan sus conexiones). Se renueva la actividad cuando hay latido.
    if (a.touch && idleMs >= TOUCH_EVERY_MS) await touchActivity({ tenantId: a.tenantId, userId: a.userId, sessionId: a.sessionId, now });
    return { expired: false, sessionIdleMin: limits.sessionIdleMin };
  }
  if (idleMs > limits.sessionIdleMin * 60_000) {
    await endSessionConnections(a.tenantId, a.userId, a.sessionId, "inactividad_web");
    return { expired: true, sessionIdleMin: limits.sessionIdleMin };
  }
  if (a.touch && idleMs >= TOUCH_EVERY_MS) await touchActivity({ tenantId: a.tenantId, userId: a.userId, sessionId: a.sessionId, now });
  return { expired: false, sessionIdleMin: limits.sessionIdleMin };
}

/** Cierre de sesión (manual o por inactividad): termina las conexiones MCP de la persona y borra el rastro de actividad. */
export async function closePanelSession(a: { tenantId: string; userId: string; sessionId: string | null; reason: EndReason }): Promise<void> {
  // Por inactividad solo se cortan las de esta sesión; al cerrar sesión a mano, todas las de la persona.
  if (a.reason === "inactividad_web" && a.sessionId) await endSessionConnections(a.tenantId, a.userId, a.sessionId, a.reason);
  else await endUserConnections(a.tenantId, a.userId, a.reason);
  if (a.sessionId) await clearActivity(a.tenantId, a.userId, a.sessionId);
}
