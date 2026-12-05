import Link from "next/link";
import { getCaja, type CajaFilters } from "./actions";
import { CajaActions } from "@/components/admin/finanzas/movement-dialogs";
import { CajaFilterBar } from "@/components/admin/finanzas/caja-filters";
import { UrlSegmented } from "@/components/admin/ui/segmented";
import { formatMoney } from "@/lib/finanzas/rules";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const fmtDate = (iso: string) => iso.split("-").reverse().join("/");

export default async function CajaPage({ searchParams }: { searchParams: Promise<CajaFilters> }) {
  const f = await searchParams;
  const { accounts, categories, movements, truncated } = await getCaja(f);
  const balancesOk = accounts.every((a) => a.balance !== null);
  const total = accounts.reduce((s, a) => s + (a.balance ?? 0), 0);

  const qs = (patch: Partial<CajaFilters>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, ...patch })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/admin/finanzas?${s}` : "/admin/finanzas";
  };

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Caja</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-neutral-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">Total</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{balancesOk ? formatMoney(total) : "No disponible"}</p>
        </div>
        {accounts.map((a) => (
          <Link key={a.id} href={qs({ account: f.account === a.id ? undefined : a.id })} className={cn("rounded-lg border bg-white p-4 hover:border-neutral-400", f.account === a.id ? "border-neutral-900" : "border-neutral-200")}>
            <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">{a.name}</p>
            <p className={cn("mt-1 text-2xl font-semibold tabular-nums", a.balance !== null && a.balance < 0 && "text-red-600")}>{a.balance === null ? "No disponible" : formatMoney(a.balance)}</p>
          </Link>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <UrlSegmented
          param="kind"
          aria-label="Tipo de movimiento"
          options={[{ value: "", label: "Todos" }, { value: "ingreso", label: "Ingresos" }, { value: "egreso", label: "Egresos" }]}
        />
        <CajaFilterBar categories={categories} />
        <CajaActions accounts={accounts} categories={categories} />
      </div>

      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
            <tr>
              <th className="px-4 py-2 font-medium">Fecha</th>
              <th className="px-4 py-2 font-medium">Detalle</th>
              <th className="px-4 py-2 font-medium">Categoría</th>
              <th className="px-4 py-2 font-medium">Caja</th>
              <th className="px-4 py-2 text-right font-medium">Monto</th>
            </tr>
          </thead>
          <tbody key={JSON.stringify(f)}>
            {movements.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-10 text-center text-neutral-500">Todavía no hay movimientos con estos filtros.</td></tr>
            ) : movements.map((m) => (
              <tr key={m.id} className="border-t border-neutral-100">
                <td className="whitespace-nowrap px-4 py-2 tabular-nums text-neutral-600">{fmtDate(m.occurred_on)}</td>
                <td className="px-4 py-2">{m.member ? <span className="font-medium">{m.member} · </span> : null}{m.description ?? "—"}</td>
                <td className="px-4 py-2 text-neutral-600">{m.transfer_group_id ? "Transferencia" : m.category}</td>
                <td className="px-4 py-2 text-neutral-600">{m.account}</td>
                <td className={cn("whitespace-nowrap px-4 py-2 text-right font-medium tabular-nums", m.kind === "ingreso" ? "text-emerald-700" : "text-red-700")}>
                  {m.kind === "ingreso" ? "+" : "−"}{formatMoney(m.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {truncated ? <p className="text-xs text-neutral-500">Se muestran los 200 más recientes. Acotá las fechas para ver otros.</p> : null}
    </div>
  );
}
