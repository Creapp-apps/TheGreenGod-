import type { AuditRow } from "@/lib/platform/audit";

export function AuditTable({ rows }: { rows: AuditRow[] }) {
  if (rows.length === 0) return <p className="rounded-xl border border-pub-line bg-white p-6 text-center text-sm text-pub-muted">Todavía no hay registros.</p>;
  return (
    <ul className="grid gap-2">
      {rows.map((r) => (
        <li key={r.id} className="rounded-xl border border-pub-line bg-white p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <span className="font-semibold text-pub-ink">{r.action}</span>
            <time className="text-xs text-pub-muted" dateTime={r.at}>
              {new Date(r.at).toLocaleString("es-AR")}
            </time>
          </div>
          <p className="text-xs text-pub-muted">
            {r.actorRole ?? "sistema"}
            {r.tenantId ? ` · ONG ${r.tenantId.slice(0, 8)}` : ""}
          </p>
          {r.reason ? <p className="mt-1 text-pub-ink">Motivo: {r.reason}</p> : null}
          {Object.keys(r.meta).length > 0 ? <p className="mt-1 break-words text-xs text-pub-muted">{JSON.stringify(r.meta)}</p> : null}
        </li>
      ))}
    </ul>
  );
}
