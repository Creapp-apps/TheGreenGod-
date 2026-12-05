import type { TenantStatus } from "@/lib/platform/admin";

const LABEL: Record<TenantStatus, string> = { provisioning: "En alta", active: "Activa", suspended: "Suspendida", cancelled: "Cancelada" };
const TONE: Record<TenantStatus, string> = {
  provisioning: "bg-amber-50 text-amber-800",
  active: "bg-emerald-50 text-emerald-800",
  suspended: "bg-orange-50 text-orange-800",
  cancelled: "bg-red-50 text-red-700",
};
export const STATUS_LABEL = LABEL;

export function StatusBadge({ status }: { status: TenantStatus }) {
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[status]}`}>{LABEL[status]}</span>;
}
