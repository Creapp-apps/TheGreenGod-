import { requirePermission } from "@/lib/auth/roles";
import { AjustesNav } from "@/components/admin/ajustes/ajustes-nav";
import { createServerClient } from "@/lib/supabase/server";
import { getAjustesPending } from "@/lib/admin/ajustes-pending";

// Ajustes es solo admin. Menú lateral con las secciones agrupadas.
export default async function AjustesLayout({ children }: { children: React.ReactNode }) {
  const { tenantId } = await requirePermission("ajustes");
  const { docs: missing, brand: missingBrand, bot: missingBot, incorporacion: missingIncorporacion, legal: missingLegal, contacto: missingContacto, planes: missingPlanes } = await getAjustesPending(await createServerClient(), tenantId, true);
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Ajustes</h1>
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <AjustesNav missingDocs={missing} missingBrand={missingBrand} missingBot={missingBot} missingIncorporacion={missingIncorporacion} missingLegal={missingLegal} missingContacto={missingContacto} missingPlanes={missingPlanes} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
