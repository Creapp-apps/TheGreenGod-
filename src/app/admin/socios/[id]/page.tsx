import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getMember, setMemberStatus, updateMember, type MemberInput } from "../actions";
import { MemberActions } from "@/components/admin/socios/member-actions";
import { canProfile, requireAnyPermission } from "@/lib/auth/roles";
import { MemberForm } from "@/components/admin/socios/member-form";
import {
  StatusBadge,
  formatDate,
  formatFee,
} from "@/components/admin/socios/members-table";

export const dynamic = "force-dynamic";

export default async function SocioDetallePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const profile = await requireAnyPermission("socios.todos", "socios.propios");
  const canEdit = canProfile(profile, "socios.editar");
  const canDelete = canProfile(profile, "eliminar");
  const { id } = await params;
  const { error } = await searchParams;
  const m = await getMember(id);
  if (!m) notFound();

  async function onSubmit(values: MemberInput) {
    "use server";
    return updateMember(id, values);
  }
  async function toggleStatus() {
    "use server";
    const res = await setMemberStatus(id, m!.status === "activo" ? "inactivo" : "activo");
    if (res === "cupo_socios") redirect(`/admin/socios/${id}?error=cupo_socios`);
  }

  const active = m.status === "activo";

  return (
    <div className="max-w-2xl space-y-6">
      <Link href="/admin/socios" className="text-sm text-neutral-500 hover:underline">
        ← Socios
      </Link>

      {error === "cupo_socios" && (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
          Llegaste al cupo de socios de tu plan. Pedí una ampliación a MiONG.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold">
            {m.last_name}, {m.first_name}
          </h1>
          <StatusBadge status={m.status} />
        </div>
        {(canEdit || canDelete) && (
        <div className="flex items-center gap-2">
        <MemberActions
          canDelete={canDelete}
          memberId={id}
          name={`${m.first_name} ${m.last_name}`}
          redirectTo="/admin/socios"
          showEdit={false}
        />
        {canEdit && (
        <form action={toggleStatus}>
          <button
            type="submit"
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
          >
            {active ? "Marcar como inactivo" : "Marcar como activo"}
          </button>
        </form>
        )}
        </div>
        )}
      </div>

      <dl className="grid gap-3 rounded-md border border-neutral-200 p-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-neutral-500">Cuota</dt>
          <dd>{formatFee(m.fee_amount, m.fee_period)}</dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Próxima cuota</dt>
          <dd>{formatDate(m.next_due_date)}</dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Cultivo activo</dt>
          <dd>{m.cultivation_active ? "Sí" : "No"}</dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Alta</dt>
          <dd>
            {formatDate(m.joined_at)} ·{" "}
            {m.origin === "lead" ? "Desde conversación" : "Alta directa"}
          </dd>
        </div>
        <div className="sm:col-span-2 flex flex-wrap gap-4">
          {m.contact && (
            <span>
              Contacto: <span className="font-medium">{m.contact.display_name ?? m.contact.email ?? m.contact.phone ?? "Sin nombre"}</span>
            </span>
          )}
          {m.lead && (
            <Link href="/admin/leads" className="text-neutral-900 underline">
              Ver conversación de origen
            </Link>
          )}
        </div>
        {m.notes && (
          <div className="sm:col-span-2">
            <dt className="text-xs text-neutral-500">Notas</dt>
            <dd className="whitespace-pre-wrap">{m.notes}</dd>
          </div>
        )}
      </dl>

      {canEdit && (
      <MemberForm
        mode="edicion"
        onSubmit={onSubmit}
        defaultValues={{
          first_name: m.first_name,
          last_name: m.last_name,
          dni: m.dni,
          birth_date: m.birth_date,
          address: m.address,
          province: m.province,
          phone: m.contact?.phone ?? null,
          email: m.contact?.email ?? null,
          display_name: m.contact?.display_name ?? null,
          fee_amount: m.fee_amount,
          fee_period: m.fee_period,
          next_due_date: m.next_due_date,
          cultivation_active: m.cultivation_active,
          notes: m.notes,
        }}
      />
      )}
    </div>
  );
}
