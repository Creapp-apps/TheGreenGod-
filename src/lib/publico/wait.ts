/** m:ss para una cuenta regresiva. */
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** «1 minuto», «3 minutos», «40 segundos»: espera en palabras (se redondea hacia arriba en minutos). */
export function waitWords(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.ceil(seconds))} segundos`;
  const m = Math.ceil(seconds / 60);
  return m === 1 ? "1 minuto" : `${m} minutos`;
}

/** Mensaje de «demasiados intentos» con cuánto falta, si se sabe. */
export function tooManyMessage(base: string, retryAfter?: number): string {
  return retryAfter && retryAfter > 0 ? `${base} Probá de nuevo en ${waitWords(retryAfter)}.` : `${base} Probá de nuevo en unos minutos.`;
}
