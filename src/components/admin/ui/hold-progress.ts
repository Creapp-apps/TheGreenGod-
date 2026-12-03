/** Avance (0–1) de un botón de mantener apretado según el tiempo transcurrido. */
export function holdProgress(elapsedMs: number, totalMs: number): number {
  if (totalMs <= 0) return 1;
  return Math.min(1, Math.max(0, elapsedMs / totalMs));
}
