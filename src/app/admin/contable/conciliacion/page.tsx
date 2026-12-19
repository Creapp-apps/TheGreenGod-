import Link from "next/link";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { listActiveAccounts } from "@/lib/finanzas/ledger-db";
import { ReconcileBoard } from "@/components/admin/contable/reconcile-board";
import { getConciliacion } from "../conciliacion-actions";

export const dynamic = "force-dynamic";

export default async function ConciliacionPage({ searchParams }: { searchParams: Promise<{ cuenta?: string }> }) {
  const me = await requirePermission("finanzas");
  const { cuenta } = await searchParams;
  const db = getTenantDb(me.tenantId);
  const accounts = (await listActiveAccounts(db)).filter((a) => a.kind !== "efectivo");
  const current = accounts.find((a) => a.id === cuenta) ?? accounts[0];
  const [data, cats] = await Promise.all([
    current ? getConciliacion(current.id) : Promise.resolve({ lines: [], movements: [], suggestions: [] }),
    db.from("finance_categories").select("id,name,kind").eq("active", true).order("name"),
  ]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Conciliación</h1>
        <p className="text-sm text-neutral-500">Subí el extracto del banco o de MercadoPago y cruzalo con los movimientos de la caja.</p>
      </div>
      {accounts.length === 0 ? (
        <p className="rounded-xl border border-dashed border-neutral-300 p-8 text-sm text-neutral-500">Primero creá una caja de banco o MercadoPago en <Link className="underline" href="/admin/contable/cuentas">Cuentas</Link>.</p>
      ) : (
        <ReconcileBoard accounts={accounts.map((a) => ({ id: a.id, name: a.name, kind: a.kind }))} currentId={current!.id} categories={(cats.data ?? []) as unknown as { id: string; name: string; kind: "ingreso" | "egreso" }[]} {...data} />
      )}
    </div>
  );
}
