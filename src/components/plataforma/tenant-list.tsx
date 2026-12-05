import Link from "next/link";
import type { TenantStatus, TenantSummary } from "@/lib/platform/admin";
import { StatusBadge, STATUS_LABEL } from "./status-badge";
import { UsageBar } from "./usage-bar";

const FILTERS: Array<{ value: TenantStatus | "todas"; label: string }> = [
  { value: "todas", label: "Todas" },
  ...(Object.keys(STATUS_LABEL) as TenantStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] })),
];

export function TenantList({ tenants, filter }: { tenants: TenantSummary[]; filter: TenantStatus | "todas" }) {
  const shown = filter === "todas" ? tenants : tenants.filter((t) => t.status === filter);
  return (
    <div className="space-y-4">
      <nav aria-label="Filtrar por estado" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.value}
            href={f.value === "todas" ? "/plataforma" : `/plataforma?estado=${f.value}`}
            aria-current={f.value === filter ? "page" : undefined}
            className={`rounded-full border px-3 py-1 text-sm ${f.value === filter ? "border-m-primary bg-m-primary text-white" : "border-pub-line text-pub-ink hover:bg-pub-mist"}`}
          >
            {f.label}
          </Link>
        ))}
      </nav>
      {shown.length === 0 ? (
        <p className="rounded-xl border border-pub-line bg-white p-6 text-center text-sm text-pub-muted">No hay ONG en este estado.</p>
      ) : (
        <ul className="grid gap-3">
          {shown.map((t) => (
            <li key={t.id} className="grid gap-3 rounded-xl border border-pub-line bg-white p-4 md:grid-cols-[1fr_1.4fr] md:items-center">
              <div className="space-y-1">
                <Link href={`/plataforma/ong/${t.id}`} className="text-base font-semibold text-pub-ink hover:underline">
                  {t.name}
                </Link>
                <p className="text-xs text-pub-muted">{t.slug}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={t.status} />
                  <span className="text-xs text-pub-muted">Plan: {t.plan?.name ?? "sin plan"}</span>
                </div>
              </div>
              <div className="grid gap-2">
                {t.usage.length === 0 ? <p className="text-xs text-pub-muted">Sin datos de uso.</p> : t.usage.map((u) => <UsageBar key={u.metric} metric={u.metric} monthTotal={u.monthTotal} limit={u.limit} />)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
