export type OrbPos = { x: number; y: number; z: number };

/** Arco de `count` puntos, simétrico en x=0, de izquierda a derecha. `spanDeg` es la apertura total (máx. 180). */
export function orbArc(count: number, radius: number, spanDeg: number): OrbPos[] {
  if (count <= 0) return [];
  const span = (Math.min(spanDeg, 180) * Math.PI) / 180;
  return Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const a = Math.PI / 2 + span / 2 - t * span; // de izquierda (mayor ángulo) a derecha
    return { x: Math.cos(a) * radius, y: Math.max(0, Math.sin(a) * radius), z: 0 };
  });
}
