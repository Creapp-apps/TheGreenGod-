import { AccessPortalPanel } from "@/components/admin/ajustes/access-portal-panel";
import { requirePermission } from "@/lib/auth/roles";
import { getAdminState } from "@/lib/portal/store";
import { ACCESS_CAPACITY_MAX } from "@/lib/portal/gate";

export const dynamic = "force-dynamic";

export default async function IngresoPage() {
  const { tenantId } = await requirePermission("ajustes");
  const state = await getAdminState(tenantId);
  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h2 className="text-base font-semibold">Ingreso al sitio</h2>
        <p className="text-sm text-neutral-500">
          Controlá quién puede entrar al sitio público: un portal con cupo limitado donde cada visitante gasta un ingreso con su nombre.
          También podés pausar los ingresos o cerrar el acceso de forma temporal. El panel de administración nunca se bloquea.
        </p>
      </div>
      <AccessPortalPanel initial={state} capacityMax={ACCESS_CAPACITY_MAX} />
    </div>
  );
}
