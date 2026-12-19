import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { LEDGER_LIMIT, loadLedger } from "@/lib/finanzas/ledger-data";
import { todayAR } from "@/lib/finanzas/ledger";
import { parseRange } from "@/lib/finanzas/metrics";
import { formatMoney } from "@/lib/finanzas/rules";
import { buildSubdiario } from "@/lib/finanzas/subdiario";

export const dynamic = "force-dynamic";
const fmt = (iso: string) => iso.split("-").reverse().join("/");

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
        <form className="flex flex-wrap items-end gap-2" action="/admin/contable/subdiario">
          <label className="text-xs text-neutral-600">Desde<input type="date" name="from" defaultValue={range.from} className="mt-1 block h-9 rounded-md border border-neutral-300 px-2 text-sm" /></label>
          <label className="text-xs text-neutral-600">Hasta<input type="date" name="to" defaultValue={range.to} className="mt-1 block h-9 rounded-md border border-neutral-300 px-2 text-sm" /></label>
          <button type="submit" className="h-9 rounded-md border border-neutral-300 px-3 text-sm hover:bg-neutral-100">Ver</button>
          <a href={`/admin/contable/subdiario/export?from=${range.from}&to=${range.to}`} className="inline-flex h-9 items-center rounded-md bg-neutral-900 px-3 text-sm font-medium text-white hover:bg-neutral-800">Descargar CSV</a>
        </form>
      </div>
      {ledger.length >= LEDGER_LIMIT && <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Este período tiene más de {LEDGER_LIMIT} movimientos y se muestran solo los más recientes: acortá las fechas para ver todo.</p>}
      {s.rows.length === 0 ? <p className="rounded-xl border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-500">No hay ventas cobradas en este período.</p> : (
        <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500"><tr><th className="p-2">Fecha</th><th className="p-2">Comprobante</th><th className="p-2">Concepto</th><th className="p-2">Cliente</th><th className="p-2">Imputación</th><th className="p-2 text-right">Total</th></tr></thead>
            <tbody>
              {s.rows.map((r) => (
                <tr key={r.id} className="border-t border-neutral-100"><td className="p-2 text-neutral-500">{fmt(r.date)}</td><td className="p-2 font-mono text-xs">{r.number}</td><td className="p-2">{r.concept}</td><td className="p-2">{r.customer}</td><td className="p-2 text-neutral-600">{r.accounting}</td><td className={`p-2 text-right font-medium ${r.total < 0 ? "text-red-700" : ""}`}>{formatMoney(r.total)}</td></tr>
              ))}
            </tbody>
            <tfoot className="border-t border-neutral-300 bg-neutral-50 font-semibold">
              {Object.entries(s.totals.porImputacion).map(([k, v]) => <tr key={k}><td colSpan={5} className="p-2 text-right text-xs font-normal text-neutral-600">{k}</td><td className="p-2 text-right text-xs font-normal">{formatMoney(v)}</td></tr>)}
              <tr><td colSpan={5} className="p-2 text-right">Total</td><td className="p-2 text-right">{formatMoney(s.totals.total)}</td></tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
