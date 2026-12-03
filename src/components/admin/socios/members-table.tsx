import Link from "next/link";
import type { MemberRow } from "@/app/admin/socios/actions";
import { cn } from "@/lib/utils";
import { MemberActions } from "@/components/admin/socios/member-actions";

export function StatusBadge({ status }: { status: "activo" | "inactivo" }) {
  const active = status === "activo";
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-[10px] font-medium",
        active ? "bg-green-100 text-green-700" : "bg-neutral-100 text-neutral-600",
      )}
    >
      {active ? "Activo" : "Inactivo"}
    </span>
  );
}

const fmtDate = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

export function formatDate(iso: string | null) {
  return iso ? fmtDate.format(new Date(iso)) : "—";
}

export function formatFee(amount: number | null, period: "mensual" | "anual" | null) {
  if (amount == null) return "—";
  const money = new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
  }).format(amount);
  return period ? `${money} / ${period === "mensual" ? "mes" : "año"}` : money;
}

export function MembersTable({
  members,
  canEdit = true,
  canDelete = true,
}: {
  members: MemberRow[];
  canEdit?: boolean;
  canDelete?: boolean;
}) {
  const showActions = canEdit || canDelete;
  if (members.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">
        No hay socios para mostrar.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-md border border-neutral-200">
      <table className="w-full text-left text-sm">
        <thead className="bg-neutral-50 text-xs text-neutral-500">
          <tr>
            <th className="px-3 py-2 font-medium">Nombre</th>
            <th className="px-3 py-2 font-medium">DNI</th>
            <th className="px-3 py-2 font-medium">Estado</th>
            <th className="px-3 py-2 font-medium">Cuota</th>
            <th className="px-3 py-2 font-medium">Próxima cuota</th>
            <th className="px-3 py-2 font-medium">Cultivo activo</th>
            {showActions && <th className="px-3 py-2 font-medium">Acciones</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {members.map((m) => (
            <tr key={m.id} className="hover:bg-neutral-50">
              <td className="px-3 py-2">
                <Link href={`/admin/socios/${m.id}`} className="font-medium hover:underline">
                  {m.last_name}, {m.first_name}
                </Link>
              </td>
              <td className="px-3 py-2">{m.dni}</td>
              <td className="px-3 py-2">
                <StatusBadge status={m.status} />
              </td>
              <td className="px-3 py-2">{formatFee(m.fee_amount, m.fee_period)}</td>
              <td className="px-3 py-2">{formatDate(m.next_due_date)}</td>
              <td className="px-3 py-2">{m.cultivation_active ? "Sí" : "No"}</td>
              {showActions && (
                <td className="px-3 py-2">
                  <MemberActions
                    memberId={m.id}
                    name={`${m.first_name} ${m.last_name}`}
                    showEdit={canEdit}
                    canDelete={canDelete}
                  />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
