import type { CaseEventRow } from "@/lib/expedientes/types";
import { formatCaseDate } from "./labels";

const TYPE_LABEL: Record<CaseEventRow["type"], string> = {
  cambio_estado: "Cambio de estado",
  recordatorio_renovacion: "Recordatorio de renovación",
};
const STATUS_LABEL: Record<CaseEventRow["status"], string> = {
  pendiente: "Pendiente",
  enviado: "Enviado",
  omitido: "Omitido",
};

export function CaseEventsLog({ events }: { events: CaseEventRow[] }) {
  if (events.length === 0) {
    return <p className="text-sm text-neutral-500">Sin eventos.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-md border border-neutral-200">
      <table className="w-full text-left text-sm">
        <thead className="bg-neutral-50 text-xs text-neutral-500">
          <tr>
            <th className="px-3 py-2 font-medium">Tipo</th>
            <th className="px-3 py-2 font-medium">Estado</th>
            <th className="px-3 py-2 font-medium">Fecha</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {events.map((e) => (
            <tr key={e.id}>
              <td className="px-3 py-2">{TYPE_LABEL[e.type]}</td>
              <td className="px-3 py-2">{STATUS_LABEL[e.status]}</td>
              <td className="px-3 py-2">
                {formatCaseDate(e.type === "recordatorio_renovacion" ? e.scheduled_for : e.created_at)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
