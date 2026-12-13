import { requireStaff } from "@/lib/auth/roles";
import { McpPanel } from "@/components/admin/mcp/mcp-panel";
import type { AuditView, ConnView } from "@/components/admin/mcp/labels";
import { ORG_NOTICE } from "@/lib/mcp/consideraciones";
import { getMcpSettings } from "@/lib/mcp/settings";
import { detectAnomalies } from "@/lib/mcp/anomalies";
import { listProposals } from "@/lib/mcp/proposals";
import { listAudit, listConnections } from "@/lib/mcp/store";
import { getTenantDb } from "@/lib/tenant/db";

export const dynamic = "force-dynamic";

const FALLAS: Record<string, string> = {
  transicion_invalida: "el turno ya no admite ese cambio",
  no_encontrada: "ya no existe",
  no_autorizado: "sin permiso",
  cupo_socios: "no hay cupo de socios",
  cambio_concurrente: "cambió mientras tanto",
  paso_cerrado: "la solicitud ya está cerrada",
  salto_invalido: "ese paso no corresponde",
};
/** Texto libre que escribió el asistente (se muestra completo y rotulado en la pantalla de aprobación). */
const textoDe = (args: unknown): string | null => {
  const n = (args as { nota?: unknown } | null)?.nota;
  return typeof n === "string" && n ? n : null;
};

const RESULTS = ["ok", "denegado", "error"];

export default async function McpPage({ searchParams }: { searchParams: Promise<{ persona?: string; herramienta?: string; resultado?: string }> }) {
  const me = await requireStaff();
  const sp = await searchParams;
  const isPresident = me.role === "presidente";
  const settings = await getMcpSettings(me.tenantId);

  const { data: profs } = await getTenantDb(me.tenantId).from("profiles").select("id, full_name");
  const people = ((profs ?? []) as { id: string; full_name: string | null }[]).map((p) => ({ id: p.id, name: p.full_name ?? "Sin nombre" }));
  const name = new Map(people.map((p) => [p.id, p.name]));

  const [proposalRows, conns, audit] = await Promise.all([
    settings.enabled ? listProposals(me.tenantId, me.id) : Promise.resolve([]),
    listConnections(me.tenantId, isPresident ? {} : { userId: me.id }),
    listAudit(me.tenantId, {
      userId: isPresident ? sp.persona || undefined : me.id,
      tool: sp.herramienta?.trim() || undefined,
      result: sp.resultado && RESULTS.includes(sp.resultado) ? sp.resultado : undefined,
      limit: 100,
    }),
  ]);

  const inusuales = new Set(settings.enabled ? (await detectAnomalies(me.tenantId).catch(() => [])).map((a) => a.connectionId) : []);
  const connections: ConnView[] = conns.map((c) => ({
    inusual: inusuales.has(c.id),
    id: c.id,
    persona: name.get(c.user_id) ?? "—",
    mia: c.user_id === me.id,
    etiqueta: c.label,
    estado: c.status,
    creada: c.created_at,
    autorizada: c.authorized_at,
    ultimoUso: c.last_used_at,
    cliente: c.last_client,
    ip: c.last_used_ip,
    pedidos: c.request_count,
    terminada: c.ended_at,
    motivo: c.end_reason,
  }));
  const auditView: AuditView[] = audit.map((a) => ({
    id: a.id,
    fecha: a.at,
    persona: name.get(a.user_id) ?? "—",
    herramienta: a.tool,
    resultado: a.result,
    filas: a.row_count,
    ms: a.duration_ms,
    ip: a.ip,
    salud: a.args_summary?._salud === true,
  }));

  return (
    <McpPanel
      isPresident={isPresident}
      enabled={settings.enabled}
      orgNotice={ORG_NOTICE}
      limits={{ sessionIdleMin: settings.limits.sessionIdleMin, connectionIdleMin: settings.limits.connectionIdleMin }}
      connections={connections}
      audit={auditView}
      proposals={proposalRows.map((r) => ({ id: r.id, resumen: r.summary, estado: r.status, creada: r.created_at, vence: r.expires_at, detalle: r.status === "fallida" ? (FALLAS[r.result?.error ?? ""] ?? "No se pudo hacer") : null, nota: textoDe(r.args) }))}
      people={people}
      filters={sp}
    />
  );
}
