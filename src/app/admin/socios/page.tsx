import Link from "next/link";
import { UrlSegmented } from "@/components/admin/ui/segmented";
import { Plus, Search } from "lucide-react";
import { listMembers } from "./actions";
import { getCaseStatusByContact } from "../expedientes/actions";
import { canProfile, requireAnyPermission } from "@/lib/auth/roles";
import { MembersTable } from "@/components/admin/socios/members-table";
import type { MemberStatus } from "@/lib/socios/types";
import { getTransferContext } from "./transfer-actions";

export const dynamic = "force-dynamic";

const TABS: { label: string; value?: MemberStatus }[] = [
  { label: "Todos" },
  { label: "Activos", value: "activo" },
  { label: "En alta", value: "en_alta" },
  { label: "Inactivos", value: "inactivo" },
];

export default async function SociosPage({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string; q?: string }>;
}) {
  const profile = await requireAnyPermission("socios.todos", "socios.propios");
  const canEdit = canProfile(profile, "socios.editar");
  const canDelete = canProfile(profile, "eliminar");
  const { estado, q } = await searchParams;
  const status: MemberStatus | undefined =
    estado === "activo" || estado === "inactivo" || estado === "en_alta" ? estado : undefined;
  const members = await listMembers({ status, q, tipo: "socio" });
  const cases = await getCaseStatusByContact(members.map((m) => m.contact_id));
  // Traslado de pacientes entre médicos: solo Presidencia y Administración.
  const transfer = canEdit ? await getTransferContext().catch(() => null) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Socios</h1>
          <p className="text-sm text-neutral-500">
            {members.length === 1 ? "1 socio registrado" : `${members.length} socios registrados`}
            {" · "}
            <Link href="/admin/expedientes" className="underline hover:text-neutral-900">
              Trámites REPROCANN en curso
            </Link>
          </p>
        </div>
        {canEdit && (
          <Link
            href="/admin/socios/nuevo"
            className="inline-flex items-center gap-2 rounded-xl bg-neutral-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-neutral-800"
          >
            <Plus className="size-4" />
            Nuevo socio
          </Link>
        )}
      </div>

      <form action="/admin/socios" className="relative">
        {status && <input type="hidden" name="estado" value={status} />}
        <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
        <input
          name="q"
          defaultValue={q}
          placeholder="Buscar por nombre, DNI o email…"
          aria-label="Buscar socios"
          className="w-full rounded-2xl border border-neutral-200 bg-white py-3 pl-11 pr-4 text-sm shadow-sm outline-none transition focus:border-neutral-900"
        />
      </form>

      <UrlSegmented
        param="estado"
        aria-label="Estado"
        options={TABS.map((t) => ({ value: t.value ?? "", label: t.label }))}
      />

      <MembersTable members={members} cases={cases} canEdit={canEdit} canDelete={canDelete} transfer={transfer} />
    </div>
  );
}
