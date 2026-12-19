import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { loadLedger } from "@/lib/finanzas/ledger-data";
import { todayAR } from "@/lib/finanzas/ledger";
import { parseRange } from "@/lib/finanzas/metrics";
import { buildSubdiario, subdiarioCsv } from "@/lib/finanzas/subdiario";

// Subdiario de ventas en CSV. GET /admin/contable/subdiario/export?from=aaaa-mm-dd&to=aaaa-mm-dd
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { tenantId } = await requirePermission("contabilidad");
  const url = new URL(request.url);
  const range = parseRange({ from: url.searchParams.get("from") ?? undefined, to: url.searchParams.get("to") ?? undefined }, todayAR());
  const sub = buildSubdiario(await loadLedger(getTenantDb(tenantId), range), range);
  return new Response(subdiarioCsv(sub), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="subdiario-ventas-${range.from}_${range.to}.csv"`, "Cache-Control": "private, no-store" },
  });
}
