import Link from "next/link";
import { NuevoSocioDocs } from "@/components/admin/socios/nuevo-socio-docs";
import { requirePermission } from "@/lib/auth/roles";

export default async function NuevoSocioPage() {
  await requirePermission("socios.editar");
  return (
    <div className="max-w-3xl space-y-4">
      <Link href="/admin/socios" className="text-sm text-neutral-500 hover:underline">
        ← Socios
      </Link>
      <h1 className="text-lg font-semibold">Nuevo socio</h1>
      <NuevoSocioDocs />
    </div>
  );
}
