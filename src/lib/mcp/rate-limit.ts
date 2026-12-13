// Límite de frecuencia por conexión (ventana fija). En memoria de la instancia: es una defensa de mejor esfuerzo
// contra un agente descontrolado; la auditoría y las alertas de actividad inusual cubren el resto.
export function createLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { start: number; n: number }>();
  return {
    allow(key: string, now: number = Date.now(), cost = 1): boolean {
      const cur = hits.get(key);
      if (!cur || now - cur.start >= windowMs) {
        if (cost > limit) return false;
        hits.set(key, { start: now, n: cost });
        if (hits.size > 5000) for (const [k, v] of hits) if (now - v.start >= windowMs) hits.delete(k);
        return true;
      }
      if (cur.n + cost > limit) return false;
      cur.n += cost;
      return true;
    },
    /** ¿Ya llegó al límite en esta ventana? (no suma) */
    over(key: string, now: number = Date.now()): boolean {
      const cur = hits.get(key);
      return !!cur && now - cur.start < windowMs && cur.n >= limit;
    },
  };
}
