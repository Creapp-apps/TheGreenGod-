import { requirePermission } from "@/lib/auth/roles";
import { listDoctors } from "@/app/admin/medicos/actions";
import { listOrgUsers } from "./actions";
import { RolesTable } from "@/components/admin/ajustes/roles-table";

export const dynamic = "force-dynamic";

export default async function RolesPage() {
  const me = await requirePermission("roles");
  const [users, doctors] = await Promise.all([listOrgUsers(), listDoctors()]);
  return (
    <div className="space-y-4">
      <h2 className="text-base font-semibold">Roles de la ONG</h2>
      <RolesTable
        users={users}
        doctors={doctors.map((d) => ({ id: d.id, full_name: d.full_name }))}
        currentUserId={me.id}
      />
    </div>
  );
}
