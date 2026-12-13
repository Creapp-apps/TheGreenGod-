import Link from "next/link";
import { MemberForm } from "@/components/admin/socios/member-form";
import { createMember, type MemberInput } from "../actions";
import { requirePermission } from "@/lib/auth/roles";

export default async function NuevoSocioPage() {
  await requirePermission("socios.editar");
  async function onSubmit(values: MemberInput) {
    "use server";
    // El formulario sube los documentos en cola con el id y recién después va a la ficha.
    return createMember(values);
  }

  return (
    <div className="max-w-3xl space-y-4">
      <Link href="/admin/socios" className="text-sm text-neutral-500 hover:underline">
        ← Socios
      </Link>
      <h1 className="text-lg font-semibold">Nuevo socio</h1>
      <MemberForm mode="alta" onSubmit={onSubmit} />
    </div>
  );
}
