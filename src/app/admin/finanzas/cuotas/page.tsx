import Link from "next/link";
import { listCuotas } from "../actions";
import { UrlSegmented } from "@/components/admin/ui/segmented";
import { PaymentButton } from "@/components/admin/finanzas/payment-dialog";
import { FEE_STATUS_LABEL, addMonths, formatMoney, periodLabel, type FeeStatus } from "@/lib/finanzas/rules";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const BADGE: Record<FeeStatus, string> = {
  al_dia: "bg-emerald-50 text-emerald-800",
  vence_pronto: "bg-amber-50 text-amber-800",
  en_mora: "bg-red-50 text-red-700",
  sin_cuota: "bg-neutral-100 text-neutral-600",
};

export default async function CuotasPage({ searchParams }: { searchParams: Promise<{ periodo?: string; estado?: string }> }) {
  const sp = await searchParams;
  const { period, rows, accounts } = await listCuotas(sp.periodo);
  const filter = sp.estado === "pendientes" || sp.estado === "mora" ? sp.estado : "";
  const shown = rows.filter((r) => (filter === "pendientes" ? !r.paid : filter === "mora" ? r.status === "en_mora" : true));

  const paidCount = rows.filter((r) => r.paid).length;
  const moraCount = rows.filter((r) => r.status === "en_mora").length;
  const collected = rows.reduce((s, r) => s + (r.paid_amount ?? 0), 0);
  const expected = rows.reduce((s, r) => s + (r.fee_amount ?? 0), 0);

  const href = (patch: { periodo?: string; estado?: string }) => {
    const p = new URLSearchParams();
    const next = { periodo: period, estado: filter, ...patch };
    if (next.periodo) p.set("periodo", next.periodo);
    if (next.estado) p.set("estado", next.estado);
    return `/admin/finanzas/cuotas?${p.toString()}`;
  };

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Cuotas de socios</h1>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={href({ periodo: addMonths(period, -1) })} aria-label="Mes anterior" className="rounded-md border border-neutral-300 px-2 py-1 hover:bg-neutral-100">←</Link>
          <h2 className="min-w-40 text-center text-base font-semibold capitalize">{periodLabel(period)}</h2>
          <Link href={href({ periodo: addMonths(period, 1) })} aria-label="Mes siguiente" className="rounded-md border border-neutral-300 px-2 py-1 hover:bg-neutral-100">→</Link>
        </div>
        <UrlSegmented
          param="estado"
          aria-label="Filtro de cuotas"
          options={[{ value: "", label: "Todos" }, { value: "pendientes", label: "Pendientes" }, { value: "mora", label: "En mora" }]}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-neutral-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">Cobrado</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{formatMoney(collected)}</p>
          <p className="text-xs text-neutral-500">de {formatMoney(expected)} esperado</p>
        </div>
        <div className="rounded-lg border border-neutral-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">Pagaron</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{paidCount} / {rows.length}</p>
        </div>
        <div className="rounded-lg border border-neutral-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">En mora</p>
          <p className={cn("mt-1 text-xl font-semibold tabular-nums", moraCount > 0 && "text-red-700")}>{moraCount}</p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
            <tr>
              <th className="px-4 py-2 font-medium">Socio</th>
              <th className="px-4 py-2 font-medium">Cuota</th>
              <th className="px-4 py-2 font-medium">Vence</th>
              <th className="px-4 py-2 font-medium">Estado</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody key={`${period}-${filter}`}>
            {shown.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-10 text-center text-neutral-500">No hay socios para mostrar.</td></tr>
            ) : shown.map((r) => (
              <tr key={r.member_id} className="border-t border-neutral-100">
                <td className="px-4 py-2"><Link href={`/admin/socios/${r.member_id}`} className="font-medium hover:underline">{r.name}</Link></td>
                <td className="px-4 py-2 tabular-nums">{r.fee_amount ? formatMoney(r.fee_amount) : "—"}</td>
                <td className="px-4 py-2 tabular-nums text-neutral-600">{r.next_due_date ? r.next_due_date.split("-").reverse().join("/") : "—"}</td>
                <td className="px-4 py-2">
                  <span className={cn("rounded px-2 py-0.5 text-xs font-medium", BADGE[r.status])}>
                    {r.paid ? `Pagó ${formatMoney(r.paid_amount ?? 0)}` : FEE_STATUS_LABEL[r.status]}
                  </span>
                </td>
                <td className="px-4 py-2 text-right">{r.paid ? null : <PaymentButton row={r} period={period} accounts={accounts} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-neutral-500">La cuota de cada socio se define en su ficha. Si falta, no figura como en mora.</p>
    </div>
  );
}
