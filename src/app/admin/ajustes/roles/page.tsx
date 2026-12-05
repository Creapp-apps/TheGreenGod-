import Link from "next/link";
import { requirePermission } from "@/lib/auth/roles";
import { listOrgUsers } from "./actions";
import { RolesTable } from "@/components/admin/ajustes/roles-table";

export const dynamic = "force-dynamic";

export default async function RolesPage() {
  const me = await requirePermission("roles");
  const users = await listOrgUsers();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Roles de la ONG</h2>
        <Link href="/admin/medicos" className="text-sm text-neutral-600 underline hover:text-neutral-900">
          Fichas profesionales de médicos
        </Link>
      </div>
      <RolesTable users={users} currentUserId={me.id} />
    </div>
  );
}
