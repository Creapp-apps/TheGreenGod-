import type { CaseEventRow } from "@/lib/expedientes/types";
import { formatCaseDate } from "./labels";
import { TERMS_MARK } from "@/lib/expedientes/messages";

const TYPE_LABEL: Record<CaseEventRow["type"], string> = {
  cambio_estado: "Cambio de estado",
  recordatorio_renovacion: "Recordatorio de renovación",
};
const STATUS_LABEL: Record<CaseEventRow["status"], string> = {
  pendiente: "Pendiente",
  enviado: "Enviado",
  omitido: "Omitido",
};

const NOTICE_LABEL: Record<string, string> = { inicial: "", recordatorio1: " · recordatorio 1", recordatorio2: " · recordatorio 2", manual: " · reenvío manual" };
const CHANNEL_LABEL: Record<string, string> = { email: "mail", whatsapp: "WhatsApp" };

/** Los avisos de términos se guardan como eventos con marca: se muestran con su canal y no como un cambio de estado. */
function eventLabel(e: CaseEventRow): string {
  if (e.type === "cambio_estado" && e.message?.startsWith(TERMS_MARK)) {
    return `Aviso de términos REPROCANN por ${CHANNEL_LABEL[e.channel ?? ""] ?? "mensaje"}${NOTICE_LABEL[e.message.slice(TERMS_MARK.length)] ?? ""}`;
  }
  return TYPE_LABEL[e.type];
}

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
              <td className="px-3 py-2">{eventLabel(e)}</td>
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
