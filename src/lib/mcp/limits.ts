import type { McpLimits } from "./types";

export const DEFAULT_LIMITS: McpLimits = { sessionIdleMin: 30, connectionIdleMin: 15, maxLifeMin: 480, pendingTtlMin: 10 };

const clamp = (v: number | undefined, min: number, max: number, def: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def;

/** Límites editables por Presidencia, siempre dentro de rango (sesión 10–60 min, conexión 5–30 min). */
export function clampLimits(input: { sessionIdleMin?: number; connectionIdleMin?: number }): McpLimits {
  return {
    ...DEFAULT_LIMITS,
    sessionIdleMin: clamp(input.sessionIdleMin, 10, 60, DEFAULT_LIMITS.sessionIdleMin),
    connectionIdleMin: clamp(input.connectionIdleMin, 5, 30, DEFAULT_LIMITS.connectionIdleMin),
  };
}
