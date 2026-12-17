import { PlanesForm } from "@/components/admin/ajustes/planes-form";
import { BrandIdentityProvider } from "@/components/brand/brand-identity";
import { brandIdentity } from "@/lib/brand/identity";
import { getBranding } from "@/lib/brand/branding";
import { PermanenciaForm } from "@/components/admin/ajustes/permanencia-form";
import { getGeneticasParaPlanes, getPermanencia, getPlanes } from "./actions";

export const dynamic = "force-dynamic";

export default async function PlanesPage() {
  const [planes, permanencia, geneticas, branding] = await Promise.all([getPlanes(), getPermanencia(), getGeneticasParaPlanes(), getBranding()]);
  // El preview de las tarjetas muestra la marca real de la ONG (logo y nombre), no un nombre genérico.
  const identity = brandIdentity(branding);
  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h2 className="text-base font-semibold">Planes de membresía</h2>
        <p className="text-sm text-neutral-500">
          Lo que el paciente elige en la dispensa: una cuota mensual fija que cubre unos gramos y se abona por adelantado. Creá los planes que quieras y elegí qué genéticas incluye cada uno. Un plan sin cuota no se ofrece, y una genética nueva no entra en ningún plan hasta que la tildes.
          El paciente nunca ve un precio por gramo.
        </p>
      </div>
      <BrandIdentityProvider value={identity}>
        <PlanesForm defaultValues={planes} geneticas={geneticas} />
      </BrandIdentityProvider>
      <PermanenciaForm defaultValues={permanencia} />
    </div>
  );
}
