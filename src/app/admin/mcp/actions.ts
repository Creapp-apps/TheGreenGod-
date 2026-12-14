"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { can } from "@/lib/auth/permissions";
import { getSessionId, requirePermission, requireStaff } from "@/lib/auth/roles";
import { clientIp } from "@/lib/identity/login";
import { CONSIDERACIONES_VERSION, ORG_NOTICE_VERSION } from "@/lib/mcp/consideraciones";
import { buildMasterPrompt } from "@/lib/mcp/master-prompt";
import { checkAuthorize, issueCode } from "@/lib/mcp/oauth/flow";
import { decideProposal } from "@/lib/mcp/proposals";
import { noticeAuthorized, noticeEnded } from "@/lib/mcp/notices";
import { getMcpSettings, setLimits, setMcpEnabled } from "@/lib/mcp/settings";
import { authorizeConnection, countLiveConnections, createPendingConnection, MAX_LIVE_CONNECTIONS, endConnection, endTenantConnections, endUserConnections, getConnection } from "@/lib/mcp/store";

// Sección MCP del panel. Conectar y revocar las propias lo puede todo el staff; activar, límites y revocar las de otros, solo Presidencia.

const refresh = () => revalidatePath("/admin/mcp");

async function origin(): Promise<string> {
  const h = await headers();
  const host = h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function setMcpEnabledAction(a: { enabled: boolean; acceptNotice: boolean }): Promise<{ ok: boolean; error?: string }> {
  const me = await requirePermission("ajustes");
  if (a.enabled && !a.acceptNotice) return { ok: false, error: "falta_aceptar" };
  await setMcpEnabled({ tenantId: me.tenantId, enabled: a.enabled, userId: me.id, noticeVersion: a.enabled ? ORG_NOTICE_VERSION : undefined });
  refresh();
  return { ok: true };
}

export async function saveLimitsAction(a: { sessionIdleMin: number; connectionIdleMin: number }): Promise<{ ok: boolean; error?: string }> {
  const me = await requirePermission("ajustes");
  await setLimits(me.tenantId, { sessionIdleMin: a.sessionIdleMin, connectionIdleMin: a.connectionIdleMin });
  refresh();
  return { ok: true };
}

/** Crea una conexión pendiente y devuelve el master prompt (la credencial se muestra solo en esta respuesta). */
export async function createConnectionAction(a: { label: string }): Promise<{ ok: boolean; masterPrompt?: string; connectUrl?: string; connectionId?: string; error?: string }> {
  const me = await requireStaff();
  const settings = await getMcpSettings(me.tenantId);
  if (!settings.enabled) return { ok: false, error: "mcp_apagado" };
  if (!(await getSessionId())) return { ok: false, error: "sin_sesion" };
  if ((await countLiveConnections(me.tenantId, me.id)) >= MAX_LIVE_CONNECTIONS) return { ok: false, error: "demasiadas" };
  const label = a.label.trim().slice(0, 60) || "Asistente";
  const conn = await createPendingConnection({ tenantId: me.tenantId, userId: me.id, label });
  const base = await origin();
  const connectUrl = `${base}/admin/mcp/conexion/${conn.id}`;
  refresh();
  return { ok: true, masterPrompt: buildMasterPrompt({ serverUrl: `${base}/api/mcp`, token: conn.token, connectUrl, label }), connectUrl, connectionId: conn.id };
}

export async function revokeConnectionAction(id: string): Promise<{ ok: boolean }> {
  const me = await requireStaff();
  const c = await getConnection(me.tenantId, id);
  if (!c) return { ok: false };
  const mine = c.user_id === me.id;
  if (!mine && !can(me.role, "ajustes")) return { ok: false };
  await endConnection({ tenantId: me.tenantId, id: c.id, reason: mine ? "manual" : "presidencia", endedBy: me.id });
  if (!mine) await noticeEnded(me.tenantId, c.user_id, c.label, "presidencia").catch(() => {});
  refresh();
  return { ok: true };
}

export async function revokeAllMineAction(): Promise<{ ok: boolean; count: number }> {
  const me = await requireStaff();
  const count = await endUserConnections(me.tenantId, me.id, "manual", me.id);
  refresh();
  return { ok: true, count };
}

export async function revokeAllAction(): Promise<{ ok: boolean; count: number }> {
  const me = await requirePermission("ajustes");
  const count = await endTenantConnections(me.tenantId, "presidencia", me.id);
  refresh();
  return { ok: true, count };
}

/** «Autorizar conexión»: exige haber aceptado la versión vigente del texto; queda atada a esta sesión web. */
export async function authorizeConnectionAction(a: { id: string; consentVersion: string; accepted: boolean }): Promise<{ ok: boolean; error?: string }> {
  const me = await requireStaff();
  if (!a.accepted) return { ok: false, error: "no_acepto" };
  if (a.consentVersion !== CONSIDERACIONES_VERSION) return { ok: false, error: "version_vieja" };
  const settings = await getMcpSettings(me.tenantId);
  if (!settings.enabled) return { ok: false, error: "mcp_apagado" };
  const webSessionId = await getSessionId();
  if (!webSessionId) return { ok: false, error: "sin_sesion" };
  const h = await headers();
  const r = await authorizeConnection({ tenantId: me.tenantId, userId: me.id, id: a.id, consentVersion: a.consentVersion, ip: clientIp(h), userAgent: h.get("user-agent"), webSessionId });
  refresh();
  if (r === "ok") {
    const c = await getConnection(me.tenantId, a.id);
    await noticeAuthorized(me.tenantId, me.id, c?.label ?? "asistente").catch(() => {});
  }
  return r === "ok" || r === "ya_autorizada" ? { ok: true } : { ok: false, error: r };
}

/** Aprobar o rechazar una propuesta del asistente: solo la persona dueña, con su sesión. El asistente no tiene camino acá. */
async function decide(id: string, approve: boolean): Promise<{ ok: boolean; error?: string; failed?: boolean }> {
  const me = await requireStaff();
  const r = await decideProposal({ tenantId: me.tenantId, userId: me.id, role: me.role, id, approve });
  refresh();
  return r;
}
export async function approveProposalAction(id: string) {
  return decide(id, true);
}
export async function rejectProposalAction(id: string) {
  return decide(id, false);
}

/** Autorización desde un asistente que se conecta solo (OAuth): crea la conexión pendiente y devuelve la redirección con el código (60 s, un solo uso). */
export async function approveOAuthAction(a: { params: Record<string, string>; consentVersion: string; accepted: boolean; deny?: boolean }): Promise<{ ok: boolean; redirectTo?: string; error?: string }> {
  const me = await requireStaff();
  const base = await origin();
  const check = checkAuthorize(a.params, base);
  if (!check.ok) return { ok: false, error: check.error };
  const { req } = check;
  const back = (extra: Record<string, string>) => {
    const u = new URL(req.redirectUri);
    for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
    if (req.state) u.searchParams.set("state", req.state);
    return u.toString();
  };
  if (a.deny) return { ok: true, redirectTo: back({ error: "access_denied" }) };
  if (!a.accepted) return { ok: false, error: "no_acepto" };
  if (a.consentVersion !== CONSIDERACIONES_VERSION) return { ok: false, error: "version_vieja" };
  const settings = await getMcpSettings(me.tenantId);
  if (!settings.enabled) return { ok: false, error: "mcp_apagado" };
  const webSessionId = await getSessionId();
  if (!webSessionId) return { ok: false, error: "sin_sesion" };
  if ((await countLiveConnections(me.tenantId, me.id)) >= MAX_LIVE_CONNECTIONS) return { ok: false, error: "demasiadas" };
  const h = await headers();
  const conn = await createPendingConnection({ tenantId: me.tenantId, userId: me.id, label: req.client.name, webSessionId });
  // La credencial real se genera al canjear el código; la que nace acá no se entrega a nadie.
  const code = issueCode({ connectionId: conn.id, req, origin: base, meta: { ws: webSessionId, cv: a.consentVersion, ip: clientIp(h), ua: h.get("user-agent")?.slice(0, 300) ?? null } });
  refresh();
  return { ok: true, redirectTo: back({ code }) };
}
