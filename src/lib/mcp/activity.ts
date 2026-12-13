import "server-only";
import { getTenantDb } from "@/lib/tenant/db";

/** Registra actividad real de la persona en el panel (latido del navegador o ingreso). Una fila por sesión web. */
export async function touchActivity(a: { tenantId: string; userId: string; sessionId: string; now?: Date }): Promise<void> {
  await getTenantDb(a.tenantId)
    .from("panel_activity")
    .upsert({ user_id: a.userId, session_id: a.sessionId, last_seen_at: (a.now ?? new Date()).toISOString() }, { onConflict: "tenant_id,user_id,session_id" });
}

export async function getActivity(tenantId: string, userId: string, sessionId: string): Promise<Date | null> {
  const { data } = await getTenantDb(tenantId).from("panel_activity").select("last_seen_at").eq("user_id", userId).eq("session_id", sessionId).maybeSingle();
  const at = (data as { last_seen_at: string } | null)?.last_seen_at;
  return at ? new Date(at) : null;
}

/** Borra el rastro de actividad de la sesión (al cerrarla): sin fila, ninguna conexión atada a ella es válida. */
export async function clearActivity(tenantId: string, userId: string, sessionId: string): Promise<void> {
  await getTenantDb(tenantId).from("panel_activity").delete().eq("user_id", userId).eq("session_id", sessionId);
}
