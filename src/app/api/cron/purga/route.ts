export const runtime = "nodejs"; // usa node:crypto (cron-auth)
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runFanout } from "@/lib/cron/fanout";
import { raiseAlert } from "@/lib/platform/alerts";
import { reportAuthOrphans } from "@/lib/platform/orphans";
import { listPurgeableTenantIds, purgeTenant, PURGE_MAX_PER_RUN } from "@/lib/platform/purge";

// Purga diaria de las ONG canceladas con el plazo de retención vencido (spec de la Fase 6). Vercel Cron llama con
// Bearer ${CRON_SECRET}. Sin Host ni sesión: lista desde el cliente de plataforma y purga cada ONG aislada (runFanout);
// una que falla no frena a la otra y se reintenta mañana (purgeTenant es idempotente). Tope de 3 ONG por corrida.
// La respuesta lleva solo conteos: nunca ids, nombres ni textos de error.

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return new Response("Unauthorized", { status: 401 });
  }

  let tenantIds: string[];
  try {
    tenantIds = await listPurgeableTenantIds(PURGE_MAX_PER_RUN);
  } catch {
    console.error("[cron purga] no se pudo listar las ONG");
    return NextResponse.json({ error: "list_failed", purged: 0, failed: 0 }, { status: 500 });
  }

  const { results, skipped } = await runFanout(
    { tenantIds: tenantIds.slice(0, PURGE_MAX_PER_RUN), budgetMs: 45_000, perTenantMs: 50_000, hardDeadlineMs: 55_000 },
    (tenantId) => purgeTenant(tenantId),
  );
  // una purga que falla cada día deja datos personales sin borrar: alerta crítica persistente por ONG y día (sin motivos ni datos)
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
  for (const r of results) {
    if (!r.ok) await raiseAlert({ kind: "purge.failed", severity: "critical", tenantId: r.tenantId, dedupeKey: `purge:${r.tenantId}:${day}` }).catch(() => {});
  }
  // revisión diaria de usuarios de Auth huérfanos (alta cortada a la mitad): solo avisa, nunca borra ni frena la purga
  await reportAuthOrphans().catch(() => console.error("[cron purga] no se pudo revisar los usuarios huérfanos de Auth"));
  const purged = results.filter((r) => r.ok).length;
  const failed = results.length - purged;
  console.log(`[cron purga] candidatas: ${tenantIds.length}, purgadas: ${purged}, con error: ${failed}, salteadas: ${skipped.length}`);
  return NextResponse.json({ purged, failed, skipped: skipped.length }, { status: failed > 0 ? 500 : 200 });
}
