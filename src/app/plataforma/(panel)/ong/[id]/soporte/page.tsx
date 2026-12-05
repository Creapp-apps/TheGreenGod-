import Link from "next/link";
import { notFound } from "next/navigation";
import { getTenantDetail } from "@/lib/platform/admin";
import { can, requirePlatformCapability } from "@/lib/platform/capabilities";
import { parseTenantId } from "@/lib/platform/panel-input";
import { getSupportDiagnostics, isSupportEnabled, listSupportGrants, type SupportDiagnostics } from "@/lib/platform/support";
import { RequestGrantForm, RevokeGrantForm } from "@/components/plataforma/support-panel";
import { Section } from "@/components/plataforma/ui";

export const dynamic = "force-dynamic";

const fmt = (iso: string) => new Date(iso).toLocaleString("es-AR");

function Diagnostics({ d }: { d: SupportDiagnostics }) {
  return (
    <Section title="Diagnóstico (solo lectura)">
      <p className="text-xs text-pub-muted">Vence {fmt(d.grant.expiresAt)}. La lectura queda auditada (una vez por minuto). No incluye registros de socios, pacientes ni mensajes.</p>
      <dl className="grid gap-1 text-sm">
        <div>Estado: {d.tenant.status} · Plan: {d.tenant.plan ?? "sin plan"}</div>
        <div>
          Topes: {d.limits ? `${d.limits.messagesMonth ?? "sin tope"} mensajes · ${d.limits.nluMonth ?? "sin tope"} interpretaciones` : "sin topes cargados"}
        </div>
      </dl>
      <h3 className="text-sm font-semibold">Consumo del mes</h3>
      <ul className="text-sm">
        {d.usage.map((u) => (
          <li key={u.metric}>
            {u.metric}: {u.monthTotal} / {u.limit ?? "sin tope"}
          </li>
        ))}
      </ul>
      <h3 className="text-sm font-semibold">Integraciones</h3>
      <ul className="text-sm">
        {d.integrations.length === 0 ? <li>Ninguna configurada.</li> : d.integrations.map((i) => <li key={i.provider}>{i.provider}: {i.status === "connected" ? "conectada" : "desconectada"}</li>)}
      </ul>
      <h3 className="text-sm font-semibold">Cantidad de registros por tabla</h3>
      <ul className="grid gap-0.5 text-sm sm:grid-cols-2">
        {d.counts.map((c) => (
          <li key={c.table}>
            {c.table}: {c.count}
          </li>
        ))}
      </ul>
      <h3 className="text-sm font-semibold">Alertas abiertas</h3>
      <ul className="text-sm">{d.openAlerts.length === 0 ? <li>Ninguna.</li> : d.openAlerts.map((a, i) => <li key={i}>{a.severity} · {a.kind} ({a.count})</li>)}</ul>
      <h3 className="text-sm font-semibold">Usuarios</h3>
      <ul className="text-sm">
        {d.users.map((u) => (
          <li key={u.email}>
            {u.email} · {u.role}
            {u.disabled ? " · deshabilitado" : ""}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export default async function SupportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ acceso?: string }> }) {
  const admin = await requirePlatformCapability("support:read");
  const id = parseTenantId((await params).id);
  if (!id) notFound();
  const tenant = await getTenantDetail(id);
  if (!tenant) notFound();
  const grantParam = parseTenantId((await searchParams).acceso);
  const [enabled, grants] = await Promise.all([isSupportEnabled(id), listSupportGrants(id)]);
  const canInvite = can(admin.role, "support:invite");

  let diagnostics: SupportDiagnostics | null = null;
  let diagnosticsError: string | null = null;
  if (grantParam) {
    try {
      diagnostics = await getSupportDiagnostics(admin, id, grantParam);
    } catch (e) {
      diagnosticsError = e instanceof Error && e.name === "SupportError" ? e.message : "No se pudo leer el diagnóstico.";
    }
  }

  return (
    <>
      <div className="space-y-1">
        <Link href={`/plataforma/ong/${id}`} className="text-sm text-pub-muted underline">
          Volver a {tenant.name}
        </Link>
        <h1 className="font-(family-name:--font-pub-serif) text-2xl font-semibold text-pub-ink">Soporte de {tenant.name}</h1>
        <p className="text-sm text-pub-muted">La ONG {enabled ? "habilitó" : "no habilitó"} el acceso de soporte.</p>
      </div>
      {diagnosticsError ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{diagnosticsError}</p> : null}
      {diagnostics ? <Diagnostics d={diagnostics} /> : null}
      {canInvite && enabled ? (
        <Section title="Pedir acceso">
          <RequestGrantForm tenantId={id} />
        </Section>
      ) : null}
      <Section title="Accesos">
        {grants.length === 0 ? (
          <p className="text-sm text-pub-muted">Todavía no hubo accesos.</p>
        ) : (
          <ul className="grid gap-2">
            {grants.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  {fmt(g.grantedAt)} → {fmt(g.expiresAt)} · {g.revokedAt ? "revocado" : g.active ? "vigente" : "vencido"} · {g.reason}
                </span>
                {g.active && g.adminId === admin.id ? (
                  <Link href={`/plataforma/ong/${id}/soporte?acceso=${g.id}`} className="underline">
                    Ver diagnóstico
                  </Link>
                ) : null}
                {g.active && canInvite ? <RevokeGrantForm tenantId={id} grantId={g.id} /> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
