// Simula instagram-sync (runFanout con los parámetros de la ruta) con latencias fijas de Graph y N ONG.
// Uso: pnpm exec tsx scripts/measure-igsync.ts
// El tiempo está escalado (1 s simulado = 1/SCALE s reales) para que corra rápido; no hay Graph real.
import { runFanout } from "../src/lib/cron/fanout";

const SCALE = 20;
const BUDGET_MS = 50_000;
const PER_TENANT_MS = 12_000;
const CONCURRENCY = 4;
const BATCH = 40; // IG_SYNC_BATCH

async function sweep(lat: number, count: number): Promise<{ ok: number; skipped: number }> {
  const ids = Array.from({ length: count }, (_, i) => `t${i}`);
  const { results, skipped } = await runFanout(
    { tenantIds: ids, budgetMs: BUDGET_MS / SCALE, perTenantMs: PER_TENANT_MS / SCALE, concurrency: CONCURRENCY },
    () => new Promise<void>((r) => setTimeout(r, lat / SCALE)),
  );
  return { ok: results.filter((r) => r.ok).length, skipped: skipped.length };
}

async function main() {
  console.log("| latencia Graph | ONG | con lote de 40 (ruta): ONG/min | sin tope de lote: ONG/min (presupuesto 50 s) |");
  console.log("|---|---|---|---|");
  for (const lat of [200, 800, 2000]) {
    for (const n of [10, 40, 100, 200]) {
      const capped = await sweep(lat, Math.min(n, BATCH));
      const free = await sweep(lat, n);
      console.log(`| ${lat} ms | ${n} | ${capped.ok} | ${free.ok} |`);
    }
  }
}
void main();
