import Link from "next/link";
import { redirect } from "next/navigation";
import { MemberForm } from "@/components/admin/socios/member-form";
import { createMember, type MemberInput } from "../actions";
import { requirePermission } from "@/lib/auth/roles";

export default async function NuevoSocioPage() {
  await requirePermission("socios.editar");
  async function onSubmit(values: MemberInput) {
    "use server";
    const res = await createMember(values);
    if (res.ok && res.memberId) redirect(`/admin/socios/${res.memberId}`);
    return { ok: res.ok, error: res.error };
  }

  return (
    <div className="max-w-2xl space-y-4">
      <Link href="/admin/socios" className="text-sm text-neutral-500 hover:underline">
        ← Socios
      </Link>
      <h1 className="text-lg font-semibold">Nuevo socio</h1>
      <MemberForm mode="alta" onSubmit={onSubmit} />
    </div>
  );
}
