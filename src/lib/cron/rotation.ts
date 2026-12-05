// Rotación diaria para crons con presupuesto de tiempo que recorren todas las ONG y corren una vez por día
// (limpiar-borradores). Sin estado ni columnas nuevas: el punto de partida avanza ROTATION_STEP posiciones por día sobre la
// lista ordenada, así las ONG que quedaron al final (salteadas por presupuesto) entran primero al día siguiente.
// Si por corrida entran al menos ROTATION_STEP ONG, dos días seguidos alcanzan para cubrir todas; con menos de ROTATION_STEP
// por corrida, quedan huecos (la respuesta del cron informa cuántas se saltearon para verlo a tiempo).

/** ONG que entran en una corrida con el presupuesto actual (45 s, del orden de 1,5 s por ONG). */
export const ROTATION_STEP = 30;
const DAY_MS = 86_400_000;

export function rotateForDay(tenantIds: readonly string[], now: number = Date.now(), step: number = ROTATION_STEP): string[] {
  const ids = [...tenantIds].sort();
  if (ids.length <= 1) return ids;
  const offset = (Math.floor(now / DAY_MS) * step) % ids.length;
  return [...ids.slice(offset), ...ids.slice(0, offset)];
}
