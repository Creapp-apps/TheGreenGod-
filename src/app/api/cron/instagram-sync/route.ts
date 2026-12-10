export const runtime = "nodejs"; // usa node:crypto (cron-auth)
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runFanout } from "@/lib/cron/fanout";
import { getMetaCreds } from "@/lib/integrations/meta";
import { listActiveMetaTenants, markIntegrationError, markIntegrationOk, markPolled } from "@/lib/integrations/service";
import { isCredentialFailure } from "@/lib/meta/graph-errors";
import { pollInstagram } from "@/lib/meta/instagram-poll";

// Respaldo del webhook de Instagram (ver instagram-poll.ts). Sin Host ni sesión: cada corrida toma hasta
// IG_SYNC_BATCH ONG activas con Instagram conectado (las nunca sondeadas o sondeadas hace más, primero; el orden lo
// da listActiveMetaTenants) y las sondea aisladas, con las credenciales de cada una. La respuesta lleva solo conteos.
export const IG_SYNC_BATCH = 40;
const BUDGET_MS = 50_000;
// 40 s: el bot (LLM + envío) corre dentro del sondeo; con 12 s se cortaba a mitad y el mensaje, ya registrado como
// «no nuevo», nunca recibía respuesta. Las ONG corren en paralelo (CONCURRENCY), así que una lenta no frena a las demás.
const PER_TENANT_MS = 40_000;
const CONCURRENCY = 4;
const HARD_DEADLINE_MS = 55_000; // maxDuration 60 con margen

type Outcome = "polled" | "skipped";

async function syncTenant(tenantId: string, signal: AbortSignal): Promise<Outcome> {
  try {
    const creds = await getMetaCreds(tenantId);
    if (!creds?.igUserId) return "skipped";
    try {
      await pollInstagram(tenantId, creds, Date.now(), signal);
    } catch (e) {
      // solo una falla de credencial (401/403, 190/10/200) marca la integración; timeout, red, 429 o 5xx no
      if (isCredentialFailure(e as { status?: number; graphCode?: number })) await markIntegrationError(tenantId, "meta").catch(() => {});
      throw e;
    }
    await markIntegrationOk(tenantId, "meta").catch(() => {});
    return "polled";
  } finally {
    // Aun si falla: una ONG rota no acapara el turno de las siguientes corridas.
    await markPolled(tenantId, "meta").catch(() => {});
  }
}

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return new Response("Unauthorized", { status: 401 });
  }
  let tenantIds: string[];
  try {
    tenantIds = (await listActiveMetaTenants({ requireIg: true, limit: IG_SYNC_BATCH })).map((t) => t.tenantId);
  } catch {
    console.error("[instagram-sync] no se pudo listar las ONG");
    return NextResponse.json({ polled: 0, failed: 0, skipped: 0 }, { status: 500 });
  }

  const { results, skipped } = await runFanout(
    { tenantIds, budgetMs: BUDGET_MS, perTenantMs: PER_TENANT_MS, hardDeadlineMs: HARD_DEADLINE_MS, concurrency: CONCURRENCY },
    syncTenant,
  );
  let polled = 0;
  let failed = 0;
  let skippedCount = skipped.length;
  for (const r of results) {
    if (!r.ok) {
      failed++;
      // Si se cortó por tiempo, el finally de syncTenant puede no haber corrido: se marca igual.
      if (r.timedOut) await markPolled(r.tenantId, "meta").catch(() => {});
    } else if (r.value === "polled") polled++;
    else skippedCount++;
  }
  if (failed > 0) console.error(`[instagram-sync] ONG con error: ${failed}`);
  const allFailed = tenantIds.length > 0 && failed === tenantIds.length;
  return NextResponse.json({ polled, failed, skipped: skippedCount }, { status: allFailed ? 500 : 200 });
}
