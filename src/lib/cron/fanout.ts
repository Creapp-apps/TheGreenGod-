// Fan-out de crons por ONG: cada ONG corre aislada (try/catch + timeout propio), con concurrencia acotada y un
// presupuesto de tiempo total. Los errores devueltos son códigos fijos: nunca incluyen el tenantId ni el mensaje
// original (pueden traer datos de la ONG).

export type FanoutResult<T> =
  | { tenantId: string; ok: true; value: T }
  | { tenantId: string; ok: false; error: "timeout" | "error"; timedOut: boolean };

export type FanoutOptions = {
  tenantIds: string[];
  /** Pasado este tiempo desde el inicio no se arranca ninguna ONG más: las pendientes van a `skipped`. */
  budgetMs: number;
  /** Tiempo máximo de cada ONG; al vencer se aborta su `signal` y se sigue con las demás. */
  perTenantMs: number;
  concurrency?: number;
  now?: () => number;
};

export async function runFanout<T>(
  opts: FanoutOptions,
  fn: (tenantId: string, signal: AbortSignal) => Promise<T>,
): Promise<{ results: FanoutResult<T>[]; skipped: string[] }> {
  const now = opts.now ?? Date.now;
  const start = now();
  const queue = [...opts.tenantIds];
  const results: FanoutResult<T>[] = [];
  const skipped: string[] = [];

  async function runOne(tenantId: string): Promise<FanoutResult<T>> {
    const ac = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => {
        ac.abort();
        resolve("timeout");
      }, opts.perTenantMs);
    });
    try {
      const work = Promise.resolve().then(() => fn(tenantId, ac.signal));
      work.catch(() => {}); // si pierde la carrera, su rechazo tardío no debe quedar sin manejar
      const r = await Promise.race([work, timeout]);
      if (r === "timeout") return { tenantId, ok: false, error: "timeout", timedOut: true };
      return { tenantId, ok: true, value: r };
    } catch {
      return { tenantId, ok: false, error: "error", timedOut: false };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function worker() {
    for (;;) {
      const tenantId = queue.shift();
      if (tenantId === undefined) return;
      if (now() - start >= opts.budgetMs) {
        skipped.push(tenantId);
        continue;
      }
      results.push(await runOne(tenantId));
    }
  }

  const n = Math.max(1, Math.min(opts.concurrency ?? 4, opts.tenantIds.length || 1));
  await Promise.all(Array.from({ length: n }, worker));
  return { results, skipped };
}
