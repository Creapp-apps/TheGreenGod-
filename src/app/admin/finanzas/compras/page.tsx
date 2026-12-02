import { listPurchases, listSupplies, listSuppliers } from "../insumos/actions";
import { listAccounts } from "../actions";
import { NewPurchaseButton, ReceiptLink } from "@/components/admin/finanzas/purchase-dialog";
import { formatMoney, formatQty } from "@/lib/finanzas/rules";

export const dynamic = "force-dynamic";

export default async function ComprasPage() {
  const [purchases, supplies, suppliers, accounts] = await Promise.all([listPurchases(), listSupplies(), listSuppliers(), listAccounts()]);

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Compras</h1>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-600">Cada compra suma stock y descuenta de la caja elegida (categoría Insumos).</p>
        <NewPurchaseButton supplies={supplies} suppliers={suppliers} accounts={accounts} />
      </div>

      <div className="space-y-2">
        {purchases.length === 0 ? (
          <p className="rounded-lg border border-neutral-200 bg-white px-4 py-10 text-center text-sm text-neutral-500">Todavía no registraste compras.</p>
        ) : purchases.map((p) => (
          <article key={p.id} className="rounded-lg border border-neutral-200 bg-white p-4">
            <header className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <span className="font-medium">{p.supplier ?? "Sin proveedor"}</span>
                <span className="ml-2 text-sm text-neutral-500">{p.purchased_on.split("-").reverse().join("/")} · {p.account}</span>
              </div>
              <span className="font-semibold tabular-nums">{formatMoney(p.total)}</span>
            </header>
            <ul className="mt-2 text-sm text-neutral-600">
              {p.items.map((i, k) => (
                <li key={k}>{i.supply}: {formatQty(i.quantity, i.unit)} × {formatMoney(i.unit_price)}</li>
              ))}
            </ul>
            {p.notes ? <p className="mt-1 text-sm text-neutral-500">{p.notes}</p> : null}
            {p.has_receipt ? <div className="mt-2"><ReceiptLink purchaseId={p.id} /></div> : null}
          </article>
        ))}
      </div>
    </div>
  );
}
