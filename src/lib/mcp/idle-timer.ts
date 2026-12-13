// Reglas del temporizador de inactividad del navegador (el vencimiento real lo decide el servidor; esto es la comodidad
// de avisar y de cerrar sin esperar al próximo pedido).
export type IdlePhase = "active" | "warning" | "expired";

export function idleState(a: { lastActivityMs: number; nowMs: number; limitMin: number; warnSec: number }): { phase: IdlePhase; remainingSec: number } {
  const remainingSec = Math.max(0, Math.ceil((a.limitMin * 60_000 - (a.nowMs - a.lastActivityMs)) / 1000));
  if (remainingSec <= 0) return { phase: "expired", remainingSec: 0 };
  return { phase: remainingSec <= a.warnSec ? "warning" : "active", remainingSec };
}

export const HEARTBEAT_EVERY_MS = 30_000;
export const shouldSendHeartbeat = (lastBeatMs: number, nowMs: number): boolean => nowMs - lastBeatMs >= HEARTBEAT_EVERY_MS;
