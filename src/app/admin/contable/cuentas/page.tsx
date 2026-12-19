import { requirePermission } from "@/lib/auth/roles";
import { can } from "@/lib/auth/permissions";
import { AccountsManager } from "@/components/admin/contable/accounts-manager";
import { listCuentas } from "../cuentas-actions";

export const dynamic = "force-dynamic";

export default async function CuentasPage() {
  const me = await requirePermission("contabilidad");
  const data = await listCuentas();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Cuentas e imputación</h1>
        <p className="text-sm text-neutral-500">Dónde entra y sale la plata (canal digital o sede) y a qué rubro contable se imputa cada categoría.</p>
      </div>
      <AccountsManager {...data} canEdit={can(me.role, "finanzas")} />
    </div>
  );
}
