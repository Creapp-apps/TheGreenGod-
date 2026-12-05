import Link from "next/link";
import { notFound } from "next/navigation";
import { getIntegration } from "@/lib/integrations/service";
import { getTenantDetail, listPlans } from "@/lib/platform/admin";
import { listAudit } from "@/lib/platform/audit";
import { can, requirePlatformCapability } from "@/lib/platform/capabilities";
import { parseTenantId } from "@/lib/platform/panel-input";
import { AuditTable } from "@/components/plataforma/audit-table";
import { IntegrationStatus } from "@/components/plataforma/integration-status";
import { StatusBadge } from "@/components/plataforma/status-badge";
import { TenantControls } from "@/components/plataforma/tenant-controls";
import { Section } from "@/components/plataforma/ui";
import { QuotaBar, UsageBar } from "@/components/plataforma/usage-bar";

export const dynamic = "force-dynamic";
// La exportación baja y comprime los archivos de la ONG: la acción vive en esta página, así que el tope va acá
// (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/02-route-segment-config/maxDuration.md).
export const maxDuration = 300;

/** Solo conectada/desconectada: no se lee ni se pasa ningún valor de la integración. */
async function metaConnected(tenantId: string): Promise<boolean> {
  try {
    return (await getIntegration(tenantId, "meta"))?.status === "connected";
  } catch {
    return false;
  }
}

export default async function TenantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requirePlatformCapability("tenants:read");
  const id = parseTenantId((await params).id);
  if (!id) notFound();
  const tenant = await getTenantDetail(id);
  if (!tenant) notFound();
  const canWrite = can(admin.role, "tenants:write");
  const [plans, connected, audit] = await Promise.all([
    canWrite ? listPlans() : Promise.resolve([]),
    metaConnected(id),
    can(admin.role, "audit:read") ? listAudit({ tenantId: id, pageSize: 20 }) : Promise.resolve(null),
  ]);
  return (
    <>
      <div className="space-y-1">
        <Link href="/plataforma" className="text-sm text-pub-muted underline">
          Volver a la lista
        </Link>
        {can(admin.role, "support:read") ? (
          <Link href={`/plataforma/ong/${id}/soporte`} className="ml-4 text-sm text-pub-muted underline">
            Soporte
          </Link>
        ) : null}
        <h1 className="font-(family-name:--font-pub-serif) text-2xl font-semibold text-pub-ink">{tenant.name}</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-pub-muted">
          <StatusBadge status={tenant.status} />
          <span>{tenant.slug}</span>
          <span>Plan: {tenant.plan?.name ?? "sin plan"}</span>
        </div>
        {tenant.statusReason ? <p className="text-sm text-pub-ink">Motivo del estado: {tenant.statusReason}</p> : null}
        {tenant.purgeAfter ? <p className="text-sm text-pub-muted">Se purga a partir del {new Date(tenant.purgeAfter).toLocaleDateString("es-AR")}.</p> : null}
      </div>

      <Section title="Consumo del mes">
        <div className="grid gap-2">
          {tenant.usage.length === 0 ? <p className="text-sm text-pub-muted">Sin datos de uso.</p> : tenant.usage.map((u) => <UsageBar key={u.metric} metric={u.metric} monthTotal={u.monthTotal} limit={u.limit} />)}
        </div>
        <div className="grid gap-2">
          {tenant.quotas ? tenant.quotas.map((q) => <QuotaBar key={q.kind} kind={q.kind} used={q.used} limit={q.limit} />) : <p className="text-sm text-pub-muted">Sin datos de cupos.</p>}
        </div>
        <p className="text-xs text-pub-muted">
          Topes: {tenant.limits ? `${tenant.limits.messagesMonth ?? "sin tope"} mensajes · ${tenant.limits.nluMonth ?? "sin tope"} interpretaciones · ${tenant.limits.staffMax ?? "sin tope"} usuarios · ${tenant.limits.membersMax ?? "sin tope"} socios · ${tenant.limits.storageMb === null ? "sin tope" : `${tenant.limits.storageMb} MB`} de archivos${tenant.limits.hardBlock ? " · corta al llegar" : ""}` : "sin topes cargados"}
        </p>
      </Section>

      <Section title="Integraciones">
        <ul className="grid gap-1">
          <IntegrationStatus name="Meta (WhatsApp e Instagram)" connected={connected} />
        </ul>
      </Section>

      <Section title="Dominios">
        {tenant.domains.length === 0 ? (
          <p className="text-sm text-pub-muted">Sin dominios.</p>
        ) : (
          <ul className="grid gap-1 text-sm">
            {tenant.domains.map((d) => (
              <li key={d.hostname} className="flex justify-between gap-2">
                <span>
                  {d.hostname}
                  {d.isPrimary ? " (principal)" : ""}
                </span>
                <span className="text-pub-muted">{d.status}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <TenantControls tenant={tenant} plans={plans} canWrite={canWrite} />

      {audit ? (
        <Section title="Auditoría de esta ONG">
          <AuditTable rows={audit.rows} />
        </Section>
      ) : null}
    </>
  );
}
