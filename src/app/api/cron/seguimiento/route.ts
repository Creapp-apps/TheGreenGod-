export const runtime = "nodejs"; // usa node:crypto (cron-auth)
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runFanout } from "@/lib/cron/fanout";
import { listActiveTenantIds } from "@/lib/cron/active-tenants";
import { CONTROL_ALERT_DAYS } from "@/lib/clinica/logic";
import { listControlsDue } from "@/lib/clinica/control-alerts";
import { runTermsReminders } from "@/lib/expedientes/terms-reminders";
import { todayInTz } from "@/lib/expedientes/dates";
import { notifyPush } from "@/lib/push/send";
import { getClubTz } from "@/lib/time/zone";
import { getTenantDb } from "@/lib/tenant/db";

// Seguimiento diario (09:00 de Argentina). Recorre cada ONG activa aislada (runFanout) y hace dos cosas:
//  1. Controles: a los 10 días exactos del vencimiento avisa por push al profesional «El control de X necesita renovarse»
//     (a Administración/Presidencia les llegan todos). Corre una vez por día, así que cada control avisa una sola vez.
//  2. REPROCANN: a las 24 y 72 horas de estar esperando que la persona acepte los términos, le recuerda por mail y WhatsApp.
// La respuesta lleva solo conteos: nunca nombres, ids ni textos.

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return new Response("Unauthorized", { status: 401 });

  let tenantIds: string[];
  try {
    tenantIds = await listActiveTenantIds();
  } catch {
    console.error("[cron seguimiento] no se pudo listar las ONG");
    return NextResponse.json({ error: "list_failed" }, { status: 500 });
  }

  const { results, skipped } = await runFanout({ tenantIds, budgetMs: 45_000, perTenantMs: 20_000, hardDeadlineMs: 55_000 }, async (tenantId) => {
    const db = getTenantDb(tenantId);
    const today = todayInTz(new Date(), await getClubTz(db));
    const due = (await listControlsDue(db, today, CONTROL_ALERT_DAYS)).filter((c) => c.daysLeft === CONTROL_ALERT_DAYS);
    for (const c of due) {
      await notifyPush(tenantId, "control", { title: "Control por renovar", body: `El control de ${c.name} necesita renovarse.`, url: "/admin/panel-medico", tag: `control-${c.key}` }, { doctorId: c.doctorId ?? undefined });
    }
    const reminders = await runTermsReminders(db, tenantId);
    return { controls: due.length, reminders };
  });

  const failed = results.filter((r) => !r.ok).length;
  const controls = results.reduce((n, r) => n + (r.ok ? r.value.controls : 0), 0);
  const reminders = results.reduce((n, r) => n + (r.ok ? r.value.reminders : 0), 0);
  console.log(`[cron seguimiento] ONG: ${tenantIds.length}, controles avisados: ${controls}, recordatorios: ${reminders}, con error: ${failed}, salteadas: ${skipped.length}`);
  return NextResponse.json({ controls, reminders, failed, skipped: skipped.length }, { status: failed > 0 ? 500 : 200 });
}
