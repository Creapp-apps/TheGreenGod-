export type Tier = "a" | "b";
export type TierInput = { webgl: boolean; reducedMotion: boolean; memoryGb?: number; cores?: number };

/** "a" = 3D real (three.js); "b" = CSS 3D + GSAP de respaldo. */
export function pickTier(i: TierInput): Tier {
  if (!i.webgl || i.reducedMotion) return "b";
  if (i.memoryGb !== undefined && i.memoryGb <= 2) return "b";
  if (i.cores !== undefined && i.cores <= 2) return "b";
  return "a";
}
