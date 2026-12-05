import { randomInt } from "node:crypto";

/**
 * Tiempo mínimo de respuesta contra la enumeración de cuentas: MIN_FAIL_MS + jitter de 0 a 100 ms.
 * Lo usan el login fallido (login.ts) y el pedido de recuperación (reset.ts).
 * `sleep` y `jitter` son reemplazables en tests.
 */
export const MIN_FAIL_MS = 300;
export const failTiming = {
  jitter: (): number => randomInt(0, 101),
  sleep: (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms)),
};

/** Espera lo que falte para que, desde `t0`, hayan pasado MIN_FAIL_MS + jitter. */
export async function padSince(t0: number): Promise<void> {
  const wait = MIN_FAIL_MS + failTiming.jitter() - (Date.now() - t0);
  if (wait > 0) await failTiming.sleep(wait);
}
