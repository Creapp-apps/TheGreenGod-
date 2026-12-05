export const runtime = "nodejs"; // usa node:crypto (cron-auth)
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runFanout } from "@/lib/cron/fanout";
import { rotateForDay } from "@/lib/cron/rotation";
import { listActiveTenantIds } from "@/lib/platform/tenants";
import { getTenantDb } from "@/lib/tenant/db";

// Los borradores contienen datos de salud (diagnóstico): no deben quedar vencidos
// (minimización de datos, Ley 25.326). Vercel Cron llama con Bearer ${CRON_SECRET}.
// Recorre las ONG ACTIVAS (lista desde el cliente de plataforma) y limpia cada una con getTenantDb(id): los
// borrados llevan su tenant_id y una ONG que falla no frena a las demás.

const TOKENLESS_TTL_MS = 48 * 60 * 60 * 1000;
const T = "asociacion_borradores";

/** Tres borrados secuenciales (sin repetir filas: cada uno ve lo que dejó el anterior). Lanza ante un error. */
async function cleanTenant(tenantId: string, nowIso: string, oldIso: string): Promise<number> {
  const db = getTenantDb(tenantId);
  const steps = [
    // usados (aunque `data` no se haya limpiado)
    () => db.from(T).delete().not("used_at", "is", null).select("id"),
    // vencidos
    () => db.from(T).delete().lt("expires_at", nowIso).select("id"),
    // abandonados que nunca llegaron a un link
    () => db.from(T).delete().is("token_hash", null).lt("created_at", oldIso).select("id"),
  ];
  let deleted = 0;
  for (const step of steps) {
    const { data, error } = await step();
    if (error) throw new Error(error.message);
    deleted += data?.length ?? 0;
  }
  return deleted;
}

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const oldIso = new Date(now - TOKENLESS_TTL_MS).toISOString();

  let tenantIds: string[];
  try {
    // Rotación diaria: el punto de partida avanza cada día, así las ONG que no entran en el presupuesto de hoy van primero mañana.
    tenantIds = rotateForDay(await listActiveTenantIds(), now);
  } catch {
    console.error("[cron limpiar-borradores] no se pudo listar las ONG");
    return NextResponse.json({ error: "list_failed", deleted: 0 }, { status: 500 });
  }

  const { results, skipped } = await runFanout(
    { tenantIds, budgetMs: 45_000, perTenantMs: 15_000, hardDeadlineMs: 55_000 },
    (tenantId) => cleanTenant(tenantId, nowIso, oldIso),
  );
  let deleted = 0;
  let failed = 0;
  for (const r of results) {
    if (r.ok) deleted += r.value;
    else failed++; // sin ids ni textos en el log
  }

  console.log(`[cron limpiar-borradores] ONG: ${tenantIds.length}, borrados: ${deleted}, con error: ${failed}, salteadas: ${skipped.length}`);
  // 500 si alguna falló (Vercel lo marca), pero después de intentar todas.
  return NextResponse.json({ deleted, failed, skipped: skipped.length }, { status: failed > 0 ? 500 : 200 });
}
