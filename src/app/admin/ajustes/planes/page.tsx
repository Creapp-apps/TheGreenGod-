import { PlanesForm } from "@/components/admin/ajustes/planes-form";
import { PermanenciaForm } from "@/components/admin/ajustes/permanencia-form";
import { getPermanencia, getPlanes } from "./actions";

export const dynamic = "force-dynamic";

export default async function PlanesPage() {
  const [planes, permanencia] = await Promise.all([getPlanes(), getPermanencia()]);
  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h2 className="text-base font-semibold">Planes de membresía</h2>
        <p className="text-sm text-neutral-500">
          Lo que el paciente elige en la dispensa: una cuota mensual fija que cubre unos gramos y se abona por adelantado. Un plan sin cuota no se ofrece.
          El paciente nunca ve un precio por gramo.
        </p>
      </div>
      <PlanesForm defaultValues={planes} />
      <PermanenciaForm defaultValues={permanencia} />
    </div>
  );
}
