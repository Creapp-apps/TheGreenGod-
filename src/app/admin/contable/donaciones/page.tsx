import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { listActiveAccounts } from "@/lib/finanzas/ledger-db";
import { DonationsView } from "@/components/admin/contable/donations-view";
import { listDonations } from "../donaciones-actions";

export const dynamic = "force-dynamic";

export default async function DonacionesPage() {
  const me = await requirePermission("contabilidad");
  const [donations, accounts] = await Promise.all([listDonations(), listActiveAccounts(getTenantDb(me.tenantId))]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Donaciones</h1>
        <p className="text-sm text-neutral-500">Cada donación entra a la caja, queda imputada a «Donaciones» y genera su recibo interno.</p>
      </div>
      <DonationsView donations={donations} accounts={accounts} />
    </div>
  );
}
