// Rotación diaria para crons con presupuesto de tiempo que recorren todas las ONG y corren una vez por día
// (limpiar-borradores). Sin estado ni columnas nuevas: el punto de partida avanza ROTATION_STEP posiciones por día sobre la
// lista ordenada. Garantía: si por corrida entran al menos ROTATION_STEP ONG, las ventanas de días seguidos se solapan o se
// tocan y TODAS las ONG se procesan dentro de ceil(N / ROTATION_STEP) días (60 ONG, 6 días como peor caso; con lugar para 20,
// 3 días). Con menos de ROTATION_STEP por corrida puede haber huecos: la respuesta del cron informa cuántas se saltearon.
// El paso es chico a propósito (bastante menor que la capacidad real) para no depender de que la estimación sea justa.

/** Piso de ONG que se espera procesar por corrida; también el avance diario del punto de partida. */
export const ROTATION_STEP = 10;
const DAY_MS = 86_400_000;

export function rotateForDay(tenantIds: readonly string[], now: number = Date.now(), step: number = ROTATION_STEP): string[] {
  const ids = [...tenantIds].sort();
  if (ids.length <= 1) return ids;
  const offset = (Math.floor(now / DAY_MS) * step) % ids.length;
  return [...ids.slice(offset), ...ids.slice(0, offset)];
}
