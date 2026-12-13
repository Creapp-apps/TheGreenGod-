// Límite de frecuencia por conexión (ventana fija). En memoria de la instancia: es una defensa de mejor esfuerzo
// contra un agente descontrolado; la auditoría y las alertas de actividad inusual cubren el resto.
export function createLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { start: number; n: number }>();
  return {
    allow(key: string, now: number = Date.now()): boolean {
      const cur = hits.get(key);
      if (!cur || now - cur.start >= windowMs) {
        hits.set(key, { start: now, n: 1 });
        if (hits.size > 5000) for (const [k, v] of hits) if (now - v.start >= windowMs) hits.delete(k);
        return true;
      }
      if (cur.n >= limit) return false;
      cur.n++;
      return true;
    },
  };
}
