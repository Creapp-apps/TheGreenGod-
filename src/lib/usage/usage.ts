import "server-only";
import { raiseTenantAlert } from "@/lib/platform/alerts";
import { createPlatformClient } from "@/lib/platform/db";

// Medición y límites por ONG (tenant_usage_daily / tenant_limits, tablas de plataforma). El tenantId lo pasa el
// servidor (ONG ya resuelta del pedido); nunca sale de input del usuario. Si la lectura falla, falla abierto: un
// problema de medición no corta el servicio.

export type UsageMetric = "messages_in" | "messages_out" | "nlu_calls";
export type UsageLevel = "ok" | "soft" | "hard";

/** Desde este porcentaje del tope hay aviso (soft). Lo comparten los cupos (quotas.ts). */
export const SOFT_RATIO = 0.8;

type UsageResult = { level: UsageLevel; monthTotal: number; limit: number | null };

/**
 * Suma n al contador y evalúa el nivel. Con `peek` (n = 0) solo lee: el tope duro se alcanza cuando el total YA llegó
 * al límite (el próximo envío lo pasaría); sin peek, cuando el total lo supera.
 */
async function callUsage(tenantId: string, metric: UsageMetric, n: number, peek: boolean): Promise<UsageResult> {
  try {
    const { data, error } = await createPlatformClient().rpc("usage_bump", { p_tenant: tenantId, p_metric: metric, p_n: n });
    if (error) throw new Error(error.message);
    const r = data?.[0];
    if (!r) throw new Error("respuesta vacía");
    const monthTotal = Number(r.month_total);
    const limit = r.month_limit == null ? null : Number(r.month_limit);
    if (limit === null) return { level: "ok", monthTotal, limit };
    if ((peek ? monthTotal >= limit : monthTotal > limit) && r.hard_block) {
      await raiseTenantAlert({ kind: "usage_hard_limit", severity: "critical", tenantId, scope: metric, meta: { metric, month_total: monthTotal, month_limit: limit } });
      return { level: "hard", monthTotal, limit };
    }
    if (monthTotal >= limit * SOFT_RATIO) {
      // Una alerta por ONG, métrica y día (no un log por cada mensaje). raiseTenantAlert nunca lanza.
      await raiseTenantAlert({ kind: "usage_soft_limit", severity: "warning", tenantId, scope: metric, meta: { metric, month_total: monthTotal, month_limit: limit } });
      return { level: "soft", monthTotal, limit };
    }
    return { level: "ok", monthTotal, limit };
  } catch (e) {
    console.error("usage_bump falló (se sigue sin medir)", { tenant_id: tenantId, metric, error: e instanceof Error ? e.message : "desconocido" });
    return { level: "ok", monthTotal: 0, limit: null };
  }
}

/** Suma n (≥ 0) al contador del mes. Para contar DESPUÉS de que la acción ocurrió. */
export const bumpUsage = (tenantId: string, metric: UsageMetric, n = 1): Promise<UsageResult> => callUsage(tenantId, metric, n, false);

/** Lee el uso del mes sin sumar nada: para decidir ANTES de actuar si el tope duro bloquea. */
export const peekUsage = (tenantId: string, metric: UsageMetric): Promise<UsageResult> => callUsage(tenantId, metric, 0, true);

const METRICS: UsageMetric[] = ["messages_in", "messages_out", "nlu_calls"];

export async function getUsageSummary(tenantId: string): Promise<Array<{ metric: UsageMetric; monthTotal: number; limit: number | null }>> {
  const db = createPlatformClient();
  // primer día del mes en Buenos Aires (el huso con el que usage_bump arma el día)
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
  const monthStart = `${today.slice(0, 7)}-01`;
  const [usage, lim] = await Promise.all([
    db.from("tenant_usage_daily").select("metric, value").eq("tenant_id", tenantId).gte("day", monthStart),
    db.from("tenant_limits").select("messages_month, nlu_month").eq("tenant_id", tenantId).maybeSingle(),
  ]);
  if (usage.error) throw new Error(`usage_read_failed: ${usage.error.message}`);
  if (lim.error) throw new Error(`usage_read_failed: ${lim.error.message}`);
  const totals: Record<string, number> = {};
  for (const r of usage.data ?? []) totals[r.metric] = (totals[r.metric] ?? 0) + Number(r.value);
  const limitOf = (m: UsageMetric) => (m === "messages_out" ? lim.data?.messages_month : m === "nlu_calls" ? lim.data?.nlu_month : null) ?? null;
  return METRICS.map((metric) => ({ metric, monthTotal: totals[metric] ?? 0, limit: limitOf(metric) }));
}
