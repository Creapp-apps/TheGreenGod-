import { OrgForm } from "@/components/admin/ajustes/org-form";
import { getOrgSettings } from "./actions";

export const dynamic = "force-dynamic";

export default async function AjustesPage() {
  const org = await getOrgSettings();
  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h2 className="text-base font-semibold">Datos legales</h2>
        <p className="text-sm text-neutral-500">
          Razón social, CUIT y registro REPROCANN. Se usan en los documentos que genera la plataforma,
          como la declaración jurada del paciente.
        </p>
      </div>
      <OrgForm defaultValues={org} section="legal" />
    </div>
  );
}
