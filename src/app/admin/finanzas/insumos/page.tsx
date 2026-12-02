import { listSupplies } from "./actions";
import { NewSupplyButton, StockButton } from "@/components/admin/finanzas/supply-dialogs";
import { formatQty } from "@/lib/finanzas/rules";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function InsumosPage() {
  const supplies = await listSupplies();
  const low = supplies.filter((s) => s.active && s.low);

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Insumos</h1>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-600">
          {low.length > 0 ? <span className="font-medium text-amber-700">{low.length} {low.length === 1 ? "insumo" : "insumos"} bajo el mínimo.</span> : "El stock se suma al registrar una compra y se descuenta acá."}
        </p>
        <NewSupplyButton />
      </div>

      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
            <tr>
              <th className="px-4 py-2 font-medium">Insumo</th>
              <th className="px-4 py-2 text-right font-medium">Stock</th>
              <th className="px-4 py-2 text-right font-medium">Mínimo</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {supplies.length === 0 ? (
              <tr><td colSpan={4} className="px-4 py-10 text-center text-neutral-500">Todavía no cargaste insumos.</td></tr>
            ) : supplies.map((s) => (
              <tr key={s.id} className={cn("border-t border-neutral-100", !s.active && "opacity-50")}>
                <td className="px-4 py-2 font-medium">{s.name}{s.active && s.low ? <span className="ml-2 rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">Stock bajo</span> : null}</td>
                <td className={cn("px-4 py-2 text-right tabular-nums", s.low && s.active && "font-semibold text-amber-700")}>{formatQty(s.stock, s.unit)}</td>
                <td className="px-4 py-2 text-right tabular-nums text-neutral-600">{formatQty(s.stock_min, s.unit)}</td>
                <td className="px-4 py-2 text-right">{s.active ? <StockButton supply={s} /> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
