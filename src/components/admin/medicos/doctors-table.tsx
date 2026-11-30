import Link from "next/link";
import type { DoctorRow } from "@/app/admin/medicos/actions";
import { cn } from "@/lib/utils";
import { DoctorAvatar } from "./doctor-avatar";
import { DoctorRowActions } from "./doctor-row-actions";

export function ActiveBadge({ active }: { active: boolean }) {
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

export function formatMoney(amount: number | null) {
  if (amount == null) return "—";
  return new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(
    amount,
  );
}

export function DoctorsTable({ doctors }: { doctors: DoctorRow[] }) {
  if (doctors.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">
        No hay médicos para mostrar.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-md border border-neutral-200">
      <table className="w-full text-left text-sm">
        <thead className="bg-neutral-50 text-xs text-neutral-500">
          <tr>
            <th className="px-3 py-2 font-medium">Nombre</th>
            <th className="px-3 py-2 font-medium">Especialidad</th>
            <th className="px-3 py-2 font-medium">REFEPS</th>
            <th className="px-3 py-2 font-medium">Monto</th>
            <th className="px-3 py-2 font-medium">Estado</th>
            <th className="px-3 py-2 text-right font-medium">Acciones</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {doctors.map((d) => (
            <tr key={d.id} className="hover:bg-neutral-50">
              <td className="px-3 py-2">
                <div className="flex items-center gap-3">
                  <DoctorAvatar url={d.avatar_url} name={d.full_name} />
                  <Link href={`/admin/medicos/${d.id}`} className="font-medium hover:underline">
                    {d.full_name}
                  </Link>
                </div>
              </td>
              <td className="px-3 py-2">{d.especialidad ?? "—"}</td>
              <td className="px-3 py-2">{d.refeps ?? "—"}</td>
              <td className="px-3 py-2">{formatMoney(d.fee_amount)}</td>
              <td className="px-3 py-2">
                <ActiveBadge active={d.active} />
              </td>
              <td className="px-3 py-2">
                <DoctorRowActions id={d.id} name={d.full_name} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
