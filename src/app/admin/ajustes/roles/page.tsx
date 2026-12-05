import { requirePermission } from "@/lib/auth/roles";
import { listOrgUsers } from "./actions";
import { RolesTable } from "@/components/admin/ajustes/roles-table";

export const dynamic = "force-dynamic";

export default async function RolesPage() {
  const me = await requirePermission("roles");
  const users = await listOrgUsers();
  return (
    <div className="space-y-4">
      <h2 className="text-base font-semibold">Roles de la ONG</h2>
      <RolesTable users={users} currentUserId={me.id} />
    </div>
  );
}
