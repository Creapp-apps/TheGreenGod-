import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { loadLedger } from "@/lib/finanzas/ledger-data";
import { todayAR } from "@/lib/finanzas/ledger";
import { parseRange, toCsv } from "@/lib/finanzas/metrics";

// Reporte de movimientos de caja en CSV. GET /admin/contable/reporte?from=aaaa-mm-dd&to=aaaa-mm-dd
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { tenantId } = await requirePermission("contabilidad");
  const url = new URL(request.url);
  const range = parseRange({ from: url.searchParams.get("from") ?? undefined, to: url.searchParams.get("to") ?? undefined }, todayAR());
  const rows = (await loadLedger(getTenantDb(tenantId), range)).filter((r) => r.origin !== "transferencia").sort((a, b) => (a.occurredOn < b.occurredOn ? -1 : 1));
  return new Response(toCsv(rows), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="movimientos-${range.from}_${range.to}.csv"`, "Cache-Control": "private, no-store" },
  });
}
