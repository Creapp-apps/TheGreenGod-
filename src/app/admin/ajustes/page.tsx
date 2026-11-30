import { requireRole } from "@/lib/auth/roles";
import { OrgForm } from "@/components/admin/ajustes/org-form";
import { getOrgSettings } from "./actions";

export const dynamic = "force-dynamic";

export default async function AjustesPage() {
  await requireRole("admin");
  const org = await getOrgSettings();

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Ajustes</h1>
        <p className="text-sm text-neutral-500">
          Datos de la organización. Se usan en los documentos que genera la plataforma,
          como la declaración jurada del paciente.
        </p>
      </div>
      <OrgForm defaultValues={org} />
    </div>
  );
}
