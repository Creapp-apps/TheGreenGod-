import { OrgForm } from "@/components/admin/ajustes/org-form";
import { getOrgSettings } from "../actions";

export const dynamic = "force-dynamic";

export default async function ContactoPage() {
  const org = await getOrgSettings();
  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h2 className="text-base font-semibold">Contacto y pie de página</h2>
        <p className="text-sm text-neutral-500">
          Cómo te encuentra la gente: domicilio, email y teléfono, todos obligatorios. Elegí cuáles se muestran en el sitio público.
        </p>
      </div>
      <OrgForm defaultValues={org} section="contacto" />
    </div>
  );
}
