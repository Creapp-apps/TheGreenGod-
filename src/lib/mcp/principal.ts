import "server-only";
import { normalizeRole } from "@/lib/auth/permissions";
import type { Profile } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getActivity } from "./activity";
import { checkConnection } from "./lifecycle";
import { getMcpSettings } from "./settings";
import { endConnection, findConnectionByToken } from "./store";
import { parseBearer } from "./token";
import type { ConnectionRow, EndReason, Principal } from "./types";

export type AuthResult =
  | { ok: true; principal: Principal; connection: ConnectionRow }
  | { ok: false; status: 401 | 403; code: "no_autorizado" | "pendiente" | "vencida" | "desactivado" | "cuenta_inactiva"; connection?: ConnectionRow };

const NO_AUTH: AuthResult = { ok: false, status: 401, code: "no_autorizado" };

/** Perfil (rol y ficha) de la persona, leído de la base de la ONG: no hay cookie en un pedido MCP. */
async function loadProfile(tenantId: string, userId: string): Promise<Profile | null> {
  const { data } = await getTenantDb(tenantId).from("profiles").select("id, role, full_name, doctor_id, active").eq("id", userId).maybeSingle();
  const raw = data as { id: string; role: string; full_name: string | null; doctor_id: string | null; active: boolean | null } | null;
  const role = normalizeRole(raw?.role);
  if (!raw || !role) return null;
  return { id: raw.id, role, full_name: raw.full_name, doctor_id: raw.doctor_id ?? null, active: raw.active ?? true, tenantId };
}

/**
 * Autentica un pedido MCP. Se corre en CADA pedido: la conexión tiene que seguir vigente y la sesión web que la autorizó
 * tiene que seguir activa (no depende de ningún cron). Un token desconocido, mal formado o de otra ONG da siempre la
 * misma respuesta. NO registra actividad web: los pedidos del agente no prolongan la sesión de la persona.
 * La ONG sale del pedido (Host), nunca de la cabecera.
 */
export async function authenticate(a: { tenantId: string; authorization: string | null; now?: Date }): Promise<AuthResult> {
  const now = a.now ?? new Date();
  const token = parseBearer(a.authorization);
  if (!token) return NO_AUTH;
  const conn = await findConnectionByToken(a.tenantId, token);
  if (!conn) return NO_AUTH;

  const settings = await getMcpSettings(a.tenantId);
  if (!settings.enabled) return { ok: false, status: 403, code: "desactivado" };

  const webSeen = conn.status === "activa" && conn.web_session_id ? await getActivity(a.tenantId, conn.user_id, conn.web_session_id) : null;
  const verdict = checkConnection(conn, webSeen, now, settings.limits);
  if (!verdict.ok) {
    if (verdict.reason === "pendiente") return { ok: false, status: 403, code: "pendiente", connection: conn };
    if (verdict.reason === "ya_terminada") return { ok: false, status: 401, code: "vencida" };
    const reason: EndReason = verdict.reason === "pendiente_vencida" ? "inactividad_mcp" : verdict.reason;
    await endConnection({ tenantId: a.tenantId, id: conn.id, reason, endedBy: null });
    return { ok: false, status: 401, code: "vencida" };
  }

  const profile = await loadProfile(a.tenantId, conn.user_id);
  if (!profile || !profile.active || profile.role === "paciente") {
    // La cuenta ya no puede usar la plataforma: la conexión termina (no queda «activa» rechazando cada llamada).
    await endConnection({ tenantId: a.tenantId, id: conn.id, reason: "desactivado", endedBy: null });
    return { ok: false, status: 403, code: "cuenta_inactiva" };
  }
  return { ok: true, principal: { tenantId: a.tenantId, connectionId: conn.id, profile }, connection: conn };
}
