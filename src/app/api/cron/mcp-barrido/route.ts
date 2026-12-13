export const runtime = "nodejs"; // usa node:crypto (cron-auth)
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runFanout } from "@/lib/cron/fanout";
import { listSweepTenantIds, sweepTenant } from "@/lib/mcp/sweep";

// Cada 5 min: pone al día las conexiones MCP vencidas de cada ONG. No es la defensa (la validez se chequea en cada
// pedido); es para que el panel muestre el estado real. La respuesta lleva solo conteos, nunca ids.
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return new Response("Unauthorized", { status: 401 });
  let tenantIds: string[];
  try {
    tenantIds = await listSweepTenantIds();
  } catch {
    console.error("[cron mcp-barrido] no se pudo listar las ONG");
    return NextResponse.json({ error: "list_failed", ended: 0, failed: 0 }, { status: 500 });
  }
  const { results, skipped } = await runFanout({ tenantIds, budgetMs: 45_000, perTenantMs: 20_000, hardDeadlineMs: 55_000, concurrency: 4 }, (id) => sweepTenant(id));
  const ended = results.reduce((n, r) => n + (r.ok ? r.value.ended : 0), 0);
  return NextResponse.json({ tenants: results.length, ended, failed: results.filter((r) => !r.ok).length, skipped: skipped.length });
}
