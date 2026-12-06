export type Vec3 = [number, number, number];

/** Medidas del invernadero (metros). El eje -z se aleja de la cámara; la puerta está en `frontZ`. */
export const GH = {
  halfW: 4.5,
  eaveH: 3,
  ridgeH: 5,
  frontZ: -14,
  length: 20,
  pathHalfW: 1.6,
} as const;

/** PRNG determinista (mulberry32): el mismo mundo en servidor, cliente y entre visitas. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Faroles del cumbrero en dos hileras alternadas; el cupo 1 es el más cercano a la puerta. */
export function lanternPositions(count: number): Vec3[] {
  if (count <= 0) return [];
  const step = (GH.length - 4) / Math.max(1, count - 1);
  return Array.from({ length: count }, (_, i) => [
    i % 2 === 0 ? -0.9 : 0.9,
    GH.ridgeH - 0.8 - (i % 3) * 0.3,
    GH.frontZ - 2 - i * step,
  ]);
}

export type PlantSpot = { x: number; z: number; scale: number; rot: number; kind: 0 | 1 | 2 };

/** Plantas del jardín: fuera del sendero y del invernadero. Determinista por semilla. */
export function gardenPlants(seed: number, count: number): PlantSpot[] {
  const rnd = mulberry32(seed);
  const out: PlantSpot[] = [];
  while (out.length < count) {
    const x = (rnd() < 0.5 ? -1 : 1) * (GH.pathHalfW + rnd() * 14);
    const z = 1 - rnd() * 43; // nunca más cerca de la cámara (z≈5) que 4 m
    const insideGh = Math.abs(x) < GH.halfW + 0.8 && z < GH.frontZ + 0.8 && z > GH.frontZ - GH.length - 0.8;
    if (insideGh || Math.abs(x) < GH.pathHalfW) continue;
    out.push({ x, z, scale: 0.45 + rnd() * 0.8, rot: rnd() * Math.PI * 2, kind: Math.floor(rnd() * 3) as 0 | 1 | 2 });
  }
  return out;
}

/** Matas de pasto: fuera del sendero y del invernadero, lejos de la cámara. Determinista por semilla. */
export function grassClumps(seed: number, count: number): PlantSpot[] {
  const rnd = mulberry32(seed);
  const out: PlantSpot[] = [];
  while (out.length < count) {
    const x = (rnd() < 0.5 ? -1 : 1) * (GH.pathHalfW + 0.05 + Math.pow(rnd(), 0.9) * 11);
    const z = 2 - rnd() * 38;
    const insideGh = Math.abs(x) < GH.halfW + 0.4 && z < GH.frontZ + 0.4 && z > GH.frontZ - GH.length - 0.4;
    if (insideGh) continue;
    out.push({ x, z, scale: 0.5 + rnd() * 0.8, rot: rnd() * Math.PI * 2, kind: 0 });
  }
  return out;
}

export const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
