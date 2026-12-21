import { requirePermission } from "@/lib/auth/roles";
import { fmtDate, ORIGIN_LABEL } from "@/components/admin/contable/labels";
import { Breakdown, RecentOperations } from "@/components/admin/contable/summary-lists";
import { RangeFilter } from "@/components/admin/contable/range-filter";
import { getTenantDb } from "@/lib/tenant/db";
import { LEDGER_LIMIT, loadLedger } from "@/lib/finanzas/ledger-data";
import { todayAR } from "@/lib/finanzas/ledger";
import { lastOperations, parseRange, summarize, type LedgerRow } from "@/lib/finanzas/metrics";
import { formatMoney } from "@/lib/finanzas/rules";

export const dynamic = "force-dynamic";

const fmt = fmtDate;

/** Enlace al origen del movimiento: al socio, o a la pantalla donde se gestiona. */
function originHref(r: LedgerRow): string | null {
  if (r.origin === "pedido") return "/admin/pedidos";
  if (r.origin === "donacion") return "/admin/contable/donaciones";
  if (r.origin === "cuota") return r.memberId ? `/admin/socios/${r.memberId}` : "/admin/finanzas/cuotas";
  if (r.origin === "canon") return r.memberId ? `/admin/socios/${r.memberId}` : null;
  return null;
}

function Card({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4 transition-[border-color,box-shadow] duration-200 hover:border-neutral-300 hover:shadow-sm">
      <p className="text-xs text-neutral-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold ${tone ?? ""}`}>{value}</p>
    </div>
  );
}

export default async function ContablePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const me = await requirePermission("contabilidad");
  const range = parseRange(await searchParams, todayAR());
  const rows = await loadLedger(getTenantDb(me.tenantId), range);
  const s = summarize(rows, range);
  const recent = lastOperations(rows.filter((r) => r.origin !== "transferencia"), 15);
  const CH: Record<string, string> = { digital: "Digital (transferencia)", sede: "Sede (presencial)", sin_dato: "Sin dato" };
  const MD: Record<string, string> = { envio: "Envío", retiro: "Retiro en sede", sin_dato: "Sin dato" };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Resumen contable</h1>
          <p className="text-sm text-neutral-500">{fmt(range.from)} al {fmt(range.to)}</p>
        </div>
        <RangeFilter basePath="/admin/contable" from={range.from} to={range.to} exportHref={`/admin/contable/reporte?from=${range.from}&to=${range.to}`} />
      </div>

      {rows.length >= LEDGER_LIMIT && <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Este período tiene más de {LEDGER_LIMIT} movimientos y se muestran solo los más recientes: acortá las fechas para ver todo.</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card label="Ingresos (netos de devoluciones)" value={formatMoney(s.ingresos)} tone="text-green-700" />
        <Card label="Egresos" value={formatMoney(s.egresos)} tone="text-red-700" />
        <Card label="Resultado" value={formatMoney(s.neto)} />
        <Card label="Ticket promedio de pedidos" value={formatMoney(s.ticketPromedioPedidos)} />
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Breakdown title="Ingresos por canal" rows={Object.entries(s.porCanal).map(([k, v]) => [CH[k], v] as [string, number])} />
        <Breakdown title="Pedidos por modo de entrega" rows={Object.entries(s.porModoEntrega).map(([k, v]) => [MD[k], v] as [string, number])} />
        <Breakdown title="Movimiento neto por caja" rows={Object.entries(s.porCuenta)} />
        <Breakdown title="Ingresos por categoría" rows={s.porCategoria.filter((c) => c.kind === "ingreso").map((c) => [c.name, c.total] as [string, number])} />
        <Breakdown title="Egresos por categoría" rows={s.porCategoria.filter((c) => c.kind === "egreso").map((c) => [c.name, c.total] as [string, number])} />
        <Breakdown title="Por origen" rows={Object.entries(s.porOrigen).map(([k, v]) => [ORIGIN_LABEL[k] ?? k, v] as [string, number])} />
      </div>

      <RecentOperations
        rows={recent.map((r) => ({ id: r.id, occurredOn: r.occurredOn, text: r.description ?? r.categoryName ?? "—", memberName: r.memberName, origin: r.origin, href: originHref(r), accountName: r.accountName, kind: r.kind, amount: r.amount }))}
      />
    </div>
  );
}
