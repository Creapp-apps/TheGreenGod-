import { requirePermission } from "@/lib/auth/roles";
import { listTemplates } from "../clinica/actions";
import { TemplatesManager } from "@/components/admin/clinica/templates-manager";

export const dynamic = "force-dynamic";

export default async function PlantillasPage() {
  await requirePermission("clinica.escribir");
  return <TemplatesManager templates={await listTemplates()} />;
}
