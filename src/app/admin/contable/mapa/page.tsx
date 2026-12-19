import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { HeatMap } from "@/components/admin/contable/heat-map";
import { aggregateByProvince, PROVINCES } from "@/lib/finanzas/jurisdiction";
import { LEDGER_LIMIT, loadLedger } from "@/lib/finanzas/ledger-data";
import { todayAR } from "@/lib/finanzas/ledger";
import { excludeReversed, parseRange } from "@/lib/finanzas/metrics";

export const dynamic = "force-dynamic";
const fmt = (iso: string) => iso.split("-").reverse().join("/");

export default async function MapaPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; modo?: string }> }) {
  const me = await requirePermission("contabilidad");
  const q = await searchParams;
  const range = parseRange(q, todayAR());
  const modo = q.modo === "envio" || q.modo === "retiro" ? q.modo : "";
  const ledger = await loadLedger(getTenantDb(me.tenantId), range);
  const rows = excludeReversed(ledger).filter((r) => r.origin === "pedido" && r.kind === "ingreso" && (!modo || r.deliveryMode === modo));
  const counts = aggregateByProvince(rows, 3);
  const names = new Map(PROVINCES.map((p) => [p.code as string, p.name]));
  const ranking = counts.filter((c) => c.code !== "sin_dato" && c.count > 0).sort((a, b) => b.count - a.count);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Mapa de pedidos</h1>
          <p className="text-sm text-neutral-500">De dónde vienen los pedidos cobrados · {fmt(range.from)} al {fmt(range.to)}</p>
        </div>
        <form className="flex flex-wrap items-end gap-2" action="/admin/contable/mapa">
          <label className="text-xs text-neutral-600">Desde<input type="date" name="from" defaultValue={range.from} className="mt-1 block h-9 rounded-md border border-neutral-300 px-2 text-sm" /></label>
          <label className="text-xs text-neutral-600">Hasta<input type="date" name="to" defaultValue={range.to} className="mt-1 block h-9 rounded-md border border-neutral-300 px-2 text-sm" /></label>
          <label className="text-xs text-neutral-600">Entrega
            <select name="modo" defaultValue={modo} className="mt-1 block h-9 rounded-md border border-neutral-300 px-2 text-sm"><option value="">Todas</option><option value="envio">Envío</option><option value="retiro">Retiro en sede</option></select>
          </label>
          <button type="submit" className="h-9 rounded-md border border-neutral-300 px-3 text-sm hover:bg-neutral-100">Ver</button>
        </form>
      </div>
      {ledger.length >= LEDGER_LIMIT && <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Este período tiene más de {LEDGER_LIMIT} movimientos y se muestran solo los más recientes: acortá las fechas para ver todo.</p>}
      <div className="grid gap-6 md:grid-cols-[minmax(0,28rem)_1fr]">
        <HeatMap counts={counts} />
        <section className="rounded-xl border border-neutral-200 bg-white p-4">
          <h2 className="mb-2 text-sm font-medium">Provincias</h2>
          {ranking.length === 0 ? <p className="text-sm text-neutral-400">Sin pedidos con provincia en este período (o con menos de 3 casos por zona).</p> : (
            <ul className="space-y-1 text-sm">{ranking.map((c) => <li key={c.code} className="flex justify-between"><span className="text-neutral-600">{names.get(c.code)}</span><span className="font-medium">{c.count}</span></li>)}</ul>
          )}
        </section>
      </div>
    </div>
  );
}
