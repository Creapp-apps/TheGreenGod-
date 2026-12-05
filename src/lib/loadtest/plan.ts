// Plan y resumen de la prueba de carga con N ONG (Fase 7). Funciones puras y deterministas: el script
// scripts/loadtest-ong.ts las usa para armar el escenario y resumir las muestras. Sin I/O.

export type Kind = "public" | "admin" | "webhook";
export const KINDS: readonly Kind[] = ["public", "admin", "webhook"];

export type ScenarioOpts = { tenants: number; rps: number; seconds: number; mix: Record<Kind, number> };
export type ScenarioEvent = { at: number; tenantIndex: number; kind: Kind };

/** PRNG determinista (mulberry32): misma semilla, misma secuencia. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Eventos ordenados por `at` (ms desde el inicio), uno cada 1000/rps ms, `rps * seconds` en total.
 * - Mezcla: cada tipo recibe su parte proporcional a su peso (el tipo más atrasado respecto de su cuota va primero).
 * - ONG: en cada bloque de `tenants` eventos aparece cada ONG exactamente una vez, en orden barajado con una semilla fija,
 *   así que ninguna ONG recibe más de un evento de diferencia y el tipo no queda atado al índice.
 */
export function buildScenario(opts: ScenarioOpts): ScenarioEvent[] {
  const { tenants, rps, seconds, mix } = opts;
  if (!Number.isInteger(tenants) || tenants < 1) throw new Error("tenants debe ser un entero >= 1");
  if (!(rps > 0) || !(seconds > 0)) throw new Error("rps y seconds deben ser > 0");
  const weights = KINDS.map((k) => mix[k] ?? 0);
  if (weights.some((w) => !(w >= 0)) || weights.reduce((s, w) => s + w, 0) <= 0) throw new Error("mix inválido");
  const sum = weights.reduce((s, w) => s + w, 0);

  const total = Math.round(rps * seconds);
  const rand = prng(0x5eed + tenants);
  const given = [0, 0, 0];
  const out: ScenarioEvent[] = [];
  let block: number[] = [];
  for (let i = 0; i < total; i++) {
    if (block.length === 0) {
      block = Array.from({ length: tenants }, (_, j) => j);
      for (let j = block.length - 1; j > 0; j--) {
        const r = Math.floor(rand() * (j + 1));
        [block[j], block[r]] = [block[r], block[j]];
      }
    }
    let best = 0;
    let bestDeficit = -Infinity;
    for (let k = 0; k < KINDS.length; k++) {
      const deficit = (weights[k] / sum) * (i + 1) - given[k];
      if (deficit > bestDeficit + 1e-9) {
        best = k;
        bestDeficit = deficit;
      }
    }
    given[best]++;
    out.push({ at: Math.round((i * 1000) / rps), tenantIndex: block.pop() as number, kind: KINDS[best] });
  }
  return out;
}

export type Sample = { kind: string; ms: number; status: number };
export type Stats = { n: number; p50: number; p95: number; p99: number; errorRate: number };

/** Percentil por rango más cercano sobre una lista ya ordenada. */
function pct(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

/** Error = sin respuesta (status 0) o 5xx. Un 4xx es una respuesta correcta del sistema (p. ej. webhook sin clave). */
const isError = (s: Sample) => s.status === 0 || s.status >= 500;

function statsOf(samples: Sample[]): Stats {
  const ms = samples.map((s) => s.ms).sort((a, b) => a - b);
  return {
    n: samples.length,
    p50: pct(ms, 50),
    p95: pct(ms, 95),
    p99: pct(ms, 99),
    errorRate: samples.length ? samples.filter(isError).length / samples.length : 0,
  };
}

export function summarize(samples: Sample[]): Stats & { byKind: Record<string, Stats> } {
  const byKind: Record<string, Stats> = {};
  for (const kind of new Set(samples.map((s) => s.kind))) byKind[kind] = statsOf(samples.filter((s) => s.kind === kind));
  return { ...statsOf(samples), byKind };
}
