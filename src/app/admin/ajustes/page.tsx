import Link from "next/link";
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
        <nav aria-label="Ajustes" className="mb-3 flex gap-1 text-sm">
          <span aria-current="page" className="rounded-md bg-neutral-900 px-3 py-1.5 font-medium text-white">
            Organización
          </span>
          <Link href="/admin/ajustes/imagenes" className="rounded-md px-3 py-1.5 text-neutral-600 hover:bg-neutral-100">
            Imágenes del sitio
          </Link>
        </nav>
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
