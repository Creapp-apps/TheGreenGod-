import Link from "next/link";
import type { CaseRow } from "@/app/admin/expedientes/actions";
import type { CaseStatus } from "@/lib/expedientes/types";
import { cn } from "@/lib/utils";
import { CASE_STATUS_LABEL, formatCaseDate } from "./labels";

const TONE: Partial<Record<CaseStatus, string>> = {
  aprobado: "bg-green-100 text-green-700",
  vencido: "bg-amber-100 text-amber-700",
  rechazado: "bg-red-100 text-red-700",
};

export function CaseStatusBadge({ status }: { status: CaseStatus }) {
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-[10px] font-medium",
        TONE[status] ?? "bg-neutral-100 text-neutral-600",
      )}
    >
      {CASE_STATUS_LABEL[status]}
    </span>
  );
}

export function CasesTable({
  cases,
  doctorNames,
}: {
  cases: CaseRow[];
  doctorNames: Record<string, string>;
}) {
  if (cases.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">
        No hay expedientes para mostrar.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-md border border-neutral-200">
      <table className="w-full text-left text-sm">
        <thead className="bg-neutral-50 text-xs text-neutral-500">
          <tr>
            <th className="px-3 py-2 font-medium">Paciente</th>
            <th className="px-3 py-2 font-medium">Estado</th>
            <th className="px-3 py-2 font-medium">Médico</th>
            <th className="px-3 py-2 font-medium">Vencimiento</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {cases.map((c) => (
            <tr key={c.id} className="hover:bg-neutral-50">
              <td className="px-3 py-2">
                <Link href={`/admin/expedientes/${c.id}`} className="font-medium hover:underline">
                  {c.display_name || c.email || c.phone || "Sin nombre"}
                </Link>
              </td>
              <td className="px-3 py-2">
                <CaseStatusBadge status={c.status} />
              </td>
              <td className="px-3 py-2">{(c.doctor_id && doctorNames[c.doctor_id]) || "—"}</td>
              <td className="px-3 py-2">{formatCaseDate(c.expires_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
