import { Search } from "lucide-react";
import { UrlSegmented } from "@/components/admin/ui/segmented";
import { listMembers } from "../socios/actions";
import { getCaseStatusByContact } from "../expedientes/actions";
import { canProfile, requireAnyPermission } from "@/lib/auth/roles";
import { MembersTable } from "@/components/admin/socios/members-table";
import type { MemberStatus } from "@/lib/socios/types";
import { getTransferContext } from "../socios/transfer-actions";

export const dynamic = "force-dynamic";

const TABS: { label: string; value?: MemberStatus }[] = [{ label: "Todos" }, { label: "Activos", value: "activo" }, { label: "Inactivos", value: "inactivo" }];

// Pacientes vinculados (código de vinculación): llegan desde Incorporación arrastrando la tarjeta a la zona «Paciente».
export default async function PacientesPage({ searchParams }: { searchParams: Promise<{ estado?: string; q?: string }> }) {
  const profile = await requireAnyPermission("socios.todos", "socios.propios");
  const canEdit = canProfile(profile, "socios.editar");
  const canDelete = canProfile(profile, "eliminar");
  const { estado, q } = await searchParams;
  const status: MemberStatus | undefined = estado === "activo" || estado === "inactivo" ? estado : undefined;
  const members = await listMembers({ status, q, tipo: "paciente" });
  const cases = await getCaseStatusByContact(members.map((m) => m.contact_id));
  const transfer = canEdit ? await getTransferContext().catch(() => null) : null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Pacientes</h1>
        <p className="text-sm text-neutral-500">{members.length === 1 ? "1 paciente registrado" : `${members.length} pacientes registrados`}</p>
      </div>
      <form action="/admin/pacientes" className="relative">
        {status && <input type="hidden" name="estado" value={status} />}
        <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
        <input name="q" defaultValue={q} placeholder="Buscar por nombre, DNI o email…" aria-label="Buscar pacientes" className="w-full rounded-2xl border border-neutral-200 bg-white py-3 pl-11 pr-4 text-sm shadow-sm outline-none transition focus:border-neutral-900" />
      </form>
      <UrlSegmented param="estado" aria-label="Estado" options={TABS.map((t) => ({ value: t.value ?? "", label: t.label }))} />
      <MembersTable members={members} cases={cases} canEdit={canEdit} canDelete={canDelete} transfer={transfer} />
    </div>
  );
}
