// Cascada de la Bandeja: cuántos elementos escalonan y con qué índice de demora.
// El índice se usa como --i en CSS (demora = --i × paso); ver .tgg-cascade / .tgg-bubble-in.

/** Filas de la lista que escalonan; las siguientes usan la demora tope (quedan fuera de vista). */
export const LIST_STAGGER_CAP = 12;
/** Mensajes del final del historial que escalonan al abrir un chat. */
export const MESSAGE_STAGGER_CAP = 10;

export function listStaggerIndex(index: number): number {
  return Math.min(index, LIST_STAGGER_CAP - 1);
}

/**
 * Índice de demora de un mensaje, o null si no debe animar.
 * - Historial inicial (`index < initialCount`): solo los últimos MESSAGE_STAGGER_CAP (los que
 *   se ven al abrir, con scroll abajo); los más viejos aparecen sin animación.
 * - Mensajes que llegan después: animan solos, sin demora.
 * Depende solo de (index, initialCount), así un mensaje ya renderizado nunca cambia de valor.
 */
export function messageStagger(index: number, initialCount: number): number | null {
  if (index >= initialCount) return 0;
  const first = initialCount - MESSAGE_STAGGER_CAP;
  return index < first ? null : index - Math.max(first, 0);
}
