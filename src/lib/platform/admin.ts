import "server-only";
import { createPlatformClient } from "@/lib/platform/db";
import type { PlatformRole } from "@/lib/platform/auth";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { getUsageSummary, type UsageMetric } from "@/lib/usage/usage";
import { recordAudit } from "./audit";
import { invalidateTenantCaches } from "./invalidate";

// Administración de ONG desde la plataforma (Fase 6). Cliente de plataforma: cada función recibe el tenantId
// explícito y nunca opera sobre `_platform`. Las acciones (server actions) y su chequeo de capacidad viven en la UI (T5+).

export type Actor = { id: string; role: PlatformRole };
export type TenantStatus = "provisioning" | "active" | "suspended" | "cancelled";

export type TenantSummary = {
  id: string;
  slug: string;
  name: string;
  status: TenantStatus;
  plan: { id: string; name: string } | null;
  usage: Array<{ metric: UsageMetric; monthTotal: number; limit: number | null }>;
  purgeAfter: string | null;
};
export type TenantDetail = TenantSummary & {
  statusReason: string | null;
  createdAt: string;
  suspendedAt: string | null;
  cancelledAt: string | null;
  purgedAt: string | null;
  domains: Array<{ hostname: string; kind: string; status: string; isPrimary: boolean }>;
  limits: { messagesMonth: number | null; nluMonth: number | null; hardBlock: boolean } | null;
};

const BAN_FOREVER = "876000h"; // mismo valor que identity/users.ts: "bloqueado" para el inicio de sesión

function assertOperable(tenantId: string): void {
  if (tenantId === PLATFORM_TENANT_ID) throw new Error("platform_tenant");
}

type TenantRowWithPlan = {
  id: string;
  slug: string;
  name: string;
  status: string;
  purge_after: string | null;
  plan_id: string | null;
  plans: { id: string; name: string } | { id: string; name: string }[] | null;
};
const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

async function summarize(r: TenantRowWithPlan): Promise<TenantSummary> {
  let usage: TenantSummary["usage"] = [];
  try {
    usage = await getUsageSummary(r.id);
  } catch {
    usage = []; // un problema de lectura de uso no tira el listado
  }
  const plan = one(r.plans);
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    status: r.status as TenantStatus,
    plan: plan ? { id: plan.id, name: plan.name } : null,
    usage,
    purgeAfter: r.purge_after,
  };
}

const SUMMARY_COLUMNS = "id, slug, name, status, purge_after, plan_id, plans(id, name)";

export async function listTenants(): Promise<TenantSummary[]> {
  const { data, error } = await createPlatformClient().from("tenants").select(SUMMARY_COLUMNS).neq("id", PLATFORM_TENANT_ID).order("created_at");
  if (error) throw new Error("tenants_read_failed");
  return Promise.all(((data ?? []) as unknown as TenantRowWithPlan[]).map(summarize));
}

export async function getTenantDetail(id: string): Promise<TenantDetail | null> {
  if (id === PLATFORM_TENANT_ID) return null;
  const db = createPlatformClient();
  const { data, error } = await db
    .from("tenants")
    .select(`${SUMMARY_COLUMNS}, status_reason, created_at, suspended_at, cancelled_at, purged_at`)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("tenants_read_failed");
  if (!data) return null;
  const row = data as unknown as TenantRowWithPlan & {
    status_reason: string | null;
    created_at: string;
    suspended_at: string | null;
    cancelled_at: string | null;
    purged_at: string | null;
  };
  const [summary, domains, limits] = await Promise.all([
    summarize(row),
    db.from("tenant_domains").select("hostname, kind, status, is_primary").eq("tenant_id", id).order("hostname"),
    db.from("tenant_limits").select("messages_month, nlu_month, hard_block").eq("tenant_id", id).maybeSingle(),
  ]);
  if (domains.error || limits.error) throw new Error("tenants_read_failed");
  return {
    ...summary,
    statusReason: row.status_reason,
    createdAt: row.created_at,
    suspendedAt: row.suspended_at,
    cancelledAt: row.cancelled_at,
    purgedAt: row.purged_at,
    domains: (domains.data ?? []).map((d) => ({ hostname: d.hostname, kind: String(d.kind), status: String(d.status), isPrimary: d.is_primary })),
    limits: limits.data ? { messagesMonth: limits.data.messages_month, nluMonth: limits.data.nlu_month, hardBlock: limits.data.hard_block } : null,
  };
}

/** Bloquea (o desbloquea) el inicio de sesión de los usuarios de la ONG en Auth. Cada fallo se cuenta, ninguno corta. */
async function setSessionsRevoked(tenantId: string, revoked: boolean): Promise<void> {
  const db = createPlatformClient();
  const { data, error } = await db.from("tenant_users").select("auth_user_id, disabled_at").eq("tenant_id", tenantId);
  if (error) {
    console.error("[admin] no se pudieron listar los usuarios de la ONG", { code: error.code });
    return;
  }
  let failed = 0;
  for (const u of data ?? []) {
    // al reactivar, los que la propia ONG deshabilitó siguen bloqueados
    if (!revoked && u.disabled_at) continue;
    try {
      const { error: e } = await db.auth.admin.updateUserById(u.auth_user_id, { ban_duration: revoked ? BAN_FOREVER : "none" });
      if (e) failed++;
    } catch {
      failed++;
    }
  }
  if (failed) console.error("[admin] usuarios sin (des)bloquear en Auth", { tenant_id: tenantId, failed });
}

/**
 * Cambia el estado de la ONG: set_tenant_status (única vía), luego audita, luego invalida cachés y, al suspender o
 * cancelar, bloquea en Auth a todos los usuarios de la ONG (sus refresh tokens dejan de servir; el acceso a datos ya lo
 * corta tenant_is_active). Si set_tenant_status lanza, no se hace nada más. Si la auditoría falla, igual se invalidan los
 * cachés y se propaga el error.
 */
export async function changeTenantStatus(
  actor: Actor,
  tenantId: string,
  to: "active" | "suspended" | "cancelled",
  reason: string,
  retentionDays?: number,
): Promise<void> {
  assertOperable(tenantId);
  const why = reason.trim();
  if (!why) throw new Error("reason_required");
  const db = createPlatformClient();
  const before = await db.from("tenants").select("status").eq("id", tenantId).maybeSingle();
  const from = (before.data as { status?: string } | null)?.status ?? "desconocido";

  const days = retentionDays ?? 90;
  const { error } = await db.rpc("set_tenant_status", { p_tenant: tenantId, p_to: to, p_reason: why, p_retention_days: days });
  if (error) throw new Error(`set_tenant_status: ${error.message}`);

  try {
    await recordAudit({
      actor,
      tenantId,
      action: `tenant.status.${to}`,
      reason: why,
      meta: { from, to, ...(to === "cancelled" ? { retention_days: days } : {}) },
    });
  } finally {
    invalidateTenantCaches(tenantId);
  }
  await setSessionsRevoked(tenantId, to !== "active");
}

type PlanRow = { id: string; name: string; messages_month: number | null; nlu_month: number | null; hard_block: boolean };

/** Asigna el plan y copia sus topes a tenant_limits (los que usa usage_bump). */
export async function assignPlan(actor: Actor, tenantId: string, planId: string): Promise<void> {
  assertOperable(tenantId);
  const db = createPlatformClient();
  const { data } = await db.from("plans").select("id, name, messages_month, nlu_month, hard_block").eq("id", planId).eq("active", true).maybeSingle();
  const plan = data as PlanRow | null;
  if (!plan) throw new Error("plan_not_found");
  const lim = await db
    .from("tenant_limits")
    .upsert({ tenant_id: tenantId, messages_month: plan.messages_month, nlu_month: plan.nlu_month, hard_block: plan.hard_block }, { onConflict: "tenant_id" });
  if (lim.error) throw new Error("plan_assign_failed");
  const t = await db.from("tenants").update({ plan_id: plan.id }).eq("id", tenantId);
  if (t.error) throw new Error("plan_assign_failed");
  invalidateTenantCaches(tenantId);
  await recordAudit({ actor, tenantId, action: "tenant.plan.assign", meta: { plan_id: plan.id, plan: plan.name } });
}

export type PlanInput = { id?: string; name: string; messagesMonth: number | null; nluMonth: number | null; hardBlock: boolean; active?: boolean };

const validCap = (n: number | null) => n === null || (Number.isInteger(n) && n >= 0);

export async function upsertPlan(actor: Actor, input: PlanInput): Promise<void> {
  const name = input.name.trim();
  if (!name || !validCap(input.messagesMonth) || !validCap(input.nluMonth)) throw new Error("plan_invalid");
  const row = {
    ...(input.id ? { id: input.id } : {}),
    name,
    messages_month: input.messagesMonth,
    nlu_month: input.nluMonth,
    hard_block: input.hardBlock,
    active: input.active ?? true,
  };
  const { error } = await createPlatformClient().from("plans").upsert(row, { onConflict: input.id ? "id" : "name" });
  if (error) throw new Error("plan_save_failed");
  await recordAudit({ actor, action: input.id ? "plan.update" : "plan.create", meta: { plan: name } });
}

export type LimitsInput = { messagesMonth: number | null; nluMonth: number | null; hardBlock: boolean };

/** Tope propio de una ONG (pisa lo copiado del plan hasta la próxima asignación). */
export async function setTenantLimitsOverride(actor: Actor, tenantId: string, limits: LimitsInput): Promise<void> {
  assertOperable(tenantId);
  if (!validCap(limits.messagesMonth) || !validCap(limits.nluMonth)) throw new Error("limits_invalid");
  const { error } = await createPlatformClient()
    .from("tenant_limits")
    .upsert({ tenant_id: tenantId, messages_month: limits.messagesMonth, nlu_month: limits.nluMonth, hard_block: limits.hardBlock }, { onConflict: "tenant_id" });
  if (error) throw new Error("limits_save_failed");
  await recordAudit({ actor, tenantId, action: "tenant.limits.override", meta: { messages_month: limits.messagesMonth ?? "sin tope", nlu_month: limits.nluMonth ?? "sin tope", hard_block: limits.hardBlock } });
}
