import type { TierInput } from "./tier";

/** Solo navegador: mide WebGL, reduced-motion, memoria y núcleos para `pickTier`. */
export function detectTierInput(): TierInput {
  let webgl = false;
  try {
    const gl = document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl");
    webgl = !!gl;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webgl = false;
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    webgl,
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    memoryGb: nav.deviceMemory,
    cores: navigator.hardwareConcurrency || undefined,
  };
}
