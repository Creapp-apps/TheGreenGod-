import { requirePermission } from "@/lib/auth/roles";
import { getSignatureState } from "../clinica/actions";
import { SignaturePad } from "@/components/admin/clinica/signature-pad";

export const dynamic = "force-dynamic";

export default async function MiFirmaPage() {
  await requirePermission("clinica.escribir");
  const s = await getSignatureState();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Mi firma</h1>
        <p className="text-sm text-neutral-500">Tu firma profesional para evoluciones, recetas y certificados.</p>
      </div>
      <SignaturePad currentUrl={s.url} hasDoctor={s.hasDoctor} />
    </div>
  );
}
