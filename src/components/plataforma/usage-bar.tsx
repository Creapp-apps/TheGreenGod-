import type { QuotaKind } from "@/lib/usage/quotas";
import type { UsageMetric } from "@/lib/usage/usage";

export const METRIC_LABEL: Record<UsageMetric, string> = {
  messages_in: "Mensajes recibidos",
  messages_out: "Mensajes enviados",
  nlu_calls: "Interpretaciones del asistente",
};

/** Consumo del mes contra su tope; con tope nulo no hay barra y dice "sin tope". */
export function UsageBar({ metric, monthTotal, limit }: { metric: UsageMetric; monthTotal: number; limit: number | null }) {
  const pct = limit && limit > 0 ? Math.min(100, Math.round((monthTotal / limit) * 100)) : 0;
  const hot = limit !== null && limit > 0 && monthTotal / limit >= 0.8;
  return (
    <div className="space-y-1" data-metric={metric}>
      <div className="flex justify-between gap-2 text-xs text-pub-muted">
        <span>{METRIC_LABEL[metric]}</span>
        <span>{limit === null ? `${monthTotal} · sin tope` : `${monthTotal} de ${limit}`}</span>
      </div>
      {limit === null ? null : (
        <div role="progressbar" aria-label={METRIC_LABEL[metric]} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(monthTotal, limit)} className="h-1.5 overflow-hidden rounded-full bg-pub-line">
          <div className={`h-full rounded-full ${hot ? "bg-red-500" : "bg-m-primary"}`} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

const QUOTA_LABEL: Record<QuotaKind, string> = { staff: "Usuarios (staff)", members: "Socios activos", storage: "Almacenamiento" };
const MB = 1024 * 1024;

/** Barra de un cupo (staff, socios, almacenamiento). El almacenamiento llega en bytes y se muestra en MB. */
export function QuotaBar({ kind, used, limit }: { kind: QuotaKind; used: number; limit: number | null }) {
  const fmt = (n: number) => (kind === "storage" ? `${(n / MB).toFixed(n >= 10 * MB ? 0 : 1)} MB` : String(n));
  const pct = limit && limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const hot = limit !== null && limit > 0 && used / limit >= 0.8;
  return (
    <div className="space-y-1" data-quota={kind}>
      <div className="flex justify-between gap-2 text-xs text-pub-muted">
        <span>{QUOTA_LABEL[kind]}</span>
        <span>{limit === null ? `${fmt(used)} · sin tope` : `${fmt(used)} de ${fmt(limit)}`}</span>
      </div>
      {limit === null ? null : (
        <div role="progressbar" aria-label={QUOTA_LABEL[kind]} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)} className="h-1.5 overflow-hidden rounded-full bg-pub-line">
          <div className={`h-full rounded-full ${hot ? "bg-red-500" : "bg-m-primary"}`} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
