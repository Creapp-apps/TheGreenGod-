import "server-only";
import { createPlatformClient } from "@/lib/platform/db";
import { getTenantDb } from "@/lib/tenant/db";
import { checkConnection } from "./lifecycle";
import { getMcpSettings } from "./settings";
import { endConnection, endTenantConnections } from "./store";
import type { ConnectionRow } from "./types";

// Barrido de limpieza. La validez se comprueba en cada pedido (route.ts), así que esto no es lo que protege:
// deja el estado y la tabla de conexiones al día (lo que ve la persona en el panel) aunque nadie haga pedidos.
const DAY = 86_400_000;

export async function sweepTenant(tenantId: string, now: Date = new Date()): Promise<{ ended: number }> {
  const settings = await getMcpSettings(tenantId);
  let ended = 0;
  if (!settings.enabled) {
    ended = await endTenantConnections(tenantId, "desactivado", null);
  } else {
    const db = getTenantDb(tenantId);
    const { data } = await db.from("mcp_connections").select("*").in("status", ["pendiente", "activa"]).limit(500);
    const { data: act } = await db.from("panel_activity").select("*").limit(5000);
    const seen = new Map(((act ?? []) as { user_id: string; session_id: string; last_seen_at: string }[]).map((a) => [`${a.user_id}:${a.session_id}`, new Date(a.last_seen_at)]));
    for (const c of (data ?? []) as ConnectionRow[]) {
      const web = c.web_session_id ? (seen.get(`${c.user_id}:${c.web_session_id}`) ?? null) : null;
      const v = checkConnection(c, web, now, settings.limits);
      if (v.ok || v.reason === "pendiente") continue;
      const reason = v.reason === "pendiente_vencida" || v.reason === "ya_terminada" ? "inactividad_mcp" : v.reason;
      await endConnection({ tenantId, id: c.id, reason, endedBy: null });
      ended++;
    }
  }
  await getTenantDb(tenantId).from("panel_activity").delete().lt("last_seen_at", new Date(now.getTime() - 2 * DAY).toISOString());
  return { ended };
}

/** ONG activas (cliente de plataforma): el barrido corre aislado en cada una. */
export async function listSweepTenantIds(): Promise<string[]> {
  const { data, error } = await createPlatformClient().from("tenants").select("id").eq("status", "active");
  if (error) throw new Error("mcp_sweep_list_failed");
  return ((data ?? []) as { id: string }[]).map((t) => t.id);
}
