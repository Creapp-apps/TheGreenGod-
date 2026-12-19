import Link from "next/link";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { LEDGER_LIMIT, loadLedger } from "@/lib/finanzas/ledger-data";
import { todayAR } from "@/lib/finanzas/ledger";
import { lastOperations, parseRange, summarize, type LedgerRow } from "@/lib/finanzas/metrics";
import { formatMoney } from "@/lib/finanzas/rules";

export const dynamic = "force-dynamic";

const fmt = (iso: string) => iso.split("-").reverse().join("/");
const ORIGIN_LABEL: Record<string, string> = { pedido: "Pedido", cuota: "Cuota", canon: "Canon de alta", donacion: "Donación", compra: "Compra", manual: "Carga manual", extracto: "Extracto", reversa: "Devolución", transferencia: "Transferencia" };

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
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <p className="text-xs text-neutral-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold ${tone ?? ""}`}>{value}</p>
    </div>
  );
}

function Breakdown({ title, rows }: { title: string; rows: [string, number][] }) {
  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-4">
      <h2 className="mb-2 text-sm font-medium">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-neutral-400">Sin datos.</p> : (
        <ul className="space-y-1 text-sm">{rows.map(([k, v]) => <li key={k} className="flex justify-between gap-3"><span className="text-neutral-600">{k}</span><span className="font-medium">{formatMoney(v)}</span></li>)}</ul>
      )}
    </section>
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
        <form className="flex flex-wrap items-end gap-2" action="/admin/contable">
          <label className="text-xs text-neutral-600">Desde<input type="date" name="from" defaultValue={range.from} className="mt-1 block h-9 rounded-md border border-neutral-300 px-2 text-sm" /></label>
          <label className="text-xs text-neutral-600">Hasta<input type="date" name="to" defaultValue={range.to} className="mt-1 block h-9 rounded-md border border-neutral-300 px-2 text-sm" /></label>
          <button type="submit" className="h-9 rounded-md border border-neutral-300 px-3 text-sm hover:bg-neutral-100">Ver</button>
          <a href={`/admin/contable/reporte?from=${range.from}&to=${range.to}`} className="inline-flex h-9 items-center rounded-md bg-neutral-900 px-3 text-sm font-medium text-white hover:bg-neutral-800">Descargar CSV</a>
        </form>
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

      <section className="space-y-2">
        <h2 className="font-medium">Últimas operaciones</h2>
        {recent.length === 0 ? <p className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">No hay movimientos en este período.</p> : (
          <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
            {recent.map((r) => {
              const href = originHref(r);
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                  <span className="text-neutral-500">{fmt(r.occurredOn)}</span>
                  <span className="min-w-0 flex-1">{r.description ?? r.categoryName ?? "—"}{r.memberName && <span className="ml-2 text-xs text-neutral-500">{r.memberName}</span>}</span>
                  {href ? <Link href={href} className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-700 hover:bg-neutral-200">{ORIGIN_LABEL[r.origin]}</Link> : <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-700">{ORIGIN_LABEL[r.origin]}</span>}
                  <span className="text-xs text-neutral-500">{r.accountName}</span>
                  <span className={`font-semibold ${r.kind === "egreso" ? "text-red-700" : "text-green-700"}`}>{r.kind === "egreso" ? "−" : "+"}{formatMoney(r.amount)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
