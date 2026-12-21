import { requirePermission } from "@/lib/auth/roles";
import { fmtDate } from "@/components/admin/contable/labels";
import { SubdiarioTable } from "@/components/admin/contable/subdiario-table";
import { RangeFilter } from "@/components/admin/contable/range-filter";
import { getTenantDb } from "@/lib/tenant/db";
import { LEDGER_LIMIT, loadLedger } from "@/lib/finanzas/ledger-data";
import { todayAR } from "@/lib/finanzas/ledger";
import { parseRange } from "@/lib/finanzas/metrics";
import { buildSubdiario } from "@/lib/finanzas/subdiario";

export const dynamic = "force-dynamic";
const fmt = fmtDate;

export default async function SubdiarioPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const me = await requirePermission("contabilidad");
  const range = parseRange(await searchParams, todayAR());
  const ledger = await loadLedger(getTenantDb(me.tenantId), range);
  const s = buildSubdiario(ledger, range);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Subdiario de ventas</h1>
          <p className="text-sm text-neutral-500">Ingresos cobrados con su imputación · {fmt(range.from)} al {fmt(range.to)}. Interno: cuando se emitan facturas, saldrá de ellas.</p>
        </div>
        <RangeFilter basePath="/admin/contable/subdiario" from={range.from} to={range.to} exportHref={`/admin/contable/subdiario/export?from=${range.from}&to=${range.to}`} />
      </div>
      {ledger.length >= LEDGER_LIMIT && <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Este período tiene más de {LEDGER_LIMIT} movimientos y se muestran solo los más recientes: acortá las fechas para ver todo.</p>}
      {s.rows.length === 0 ? <p className="rounded-xl border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-500">No hay ventas cobradas en este período.</p> : (
        <SubdiarioTable data={s} />
      )}
    </div>
  );
}
