import "server-only";
import { createPlatformClient } from "@/lib/platform/db";
import type { PlatformRole } from "@/lib/platform/auth";
import { getMailer } from "@/lib/mail/mailer";
import { tenantStatusEmail } from "@/lib/mail/templates";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { getQuotaSummary, type QuotaKind } from "@/lib/usage/quotas";
import { getUsageSummary, type UsageMetric } from "@/lib/usage/usage";
import { raiseAlert } from "./alerts";
import { assertAuditReasonSafe, recordAudit } from "./audit";
import { can, type Capability } from "./capability-table";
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
  limits: { messagesMonth: number | null; nluMonth: number | null; hardBlock: boolean; staffMax: number | null; membersMax: number | null; storageMb: number | null } | null;
  /** Uso de los cupos de la ONG (almacenamiento en bytes); null si no se pudo medir. */
  quotas: Array<{ kind: QuotaKind; used: number; limit: number | null }> | null;
};

const BAN_FOREVER = "876000h"; // mismo valor que identity/users.ts: "bloqueado" para el inicio de sesión

function assertOperable(tenantId: string): void {
  if (tenantId === PLATFORM_TENANT_ID) throw new Error("platform_tenant");
}

/** Planes y topes solo para una ONG viva: sobre una purgada o cancelada se recrearía tenant_limits (nada queda después de la purga). */
async function assertWritable(tenantId: string): Promise<void> {
  const { data } = await createPlatformClient().from("tenants").select("status, purged_at").eq("id", tenantId).maybeSingle();
  const t = data as { status?: string; purged_at?: string | null } | null;
  if (!t) throw new Error("tenant_not_found");
  if (t.purged_at || t.status === "cancelled") throw new Error("tenant_not_operable");
}

/** Primera línea de cada operación de escritura: el servicio no confía en que la acción haya chequeado el rol. */
function assertCan(actor: Actor, cap: Capability): void {
  if (!can(actor.role, cap)) throw new Error("forbidden");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** El motivo `alta:<hash>` es la marca interna del alta (provision.ts): nunca se muestra. */
const publicReason = (r: string | null) => (r && r.startsWith("alta:") ? null : r);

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
    db.from("tenant_limits").select("messages_month, nlu_month, hard_block, staff_max, members_max, storage_mb").eq("tenant_id", id).maybeSingle(),
  ]);
  if (domains.error || limits.error) throw new Error("tenants_read_failed");
  // El consumo de cupos es informativo: si falla la medición el detalle igual se muestra.
  const quotas = await getQuotaSummary(id).catch(() => null);
  return {
    ...summary,
    statusReason: publicReason(row.status_reason),
    createdAt: row.created_at,
    suspendedAt: row.suspended_at,
    cancelledAt: row.cancelled_at,
    purgedAt: row.purged_at,
    domains: (domains.data ?? []).map((d) => ({ hostname: d.hostname, kind: String(d.kind), status: String(d.status), isPrimary: d.is_primary })),
    limits: limits.data
      ? {
          messagesMonth: limits.data.messages_month,
          nluMonth: limits.data.nlu_month,
          hardBlock: limits.data.hard_block,
          staffMax: limits.data.staff_max,
          membersMax: limits.data.members_max,
          storageMb: limits.data.storage_mb,
        }
      : null,
    quotas,
  };
}

const PAGE = 1000; // tope de filas de PostgREST (max_rows)
const BATCH = 10; // actualizaciones de Auth en paralelo

/**
 * Aplica en Auth el bloqueo (`revoked`) o el desbloqueo a los usuarios de la ONG, paginando tenant_users. Al desbloquear,
 * los que la propia ONG deshabilitó (disabled_at) siguen bloqueados. Si alguna actualización falla, levanta una alerta
 * crítica persistente (una por ONG y día) y sigue: `resyncTenantBans` la reintenta. Devuelve la cantidad de fallas.
 */
async function applyBans(tenantId: string, revoked: boolean): Promise<number> {
  const db = createPlatformClient();
  let failed = 0;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from("tenant_users")
      .select("auth_user_id, disabled_at")
      .eq("tenant_id", tenantId)
      .order("auth_user_id")
      .range(from, from + PAGE - 1);
    if (error) {
      failed++;
      console.error("[admin] no se pudieron listar los usuarios de la ONG", { code: error.code });
      break;
    }
    const users = (data ?? []).filter((u) => revoked || !u.disabled_at);
    for (let i = 0; i < users.length; i += BATCH) {
      const results = await Promise.all(
        users.slice(i, i + BATCH).map(async (u) => {
          try {
            const { error: e } = await db.auth.admin.updateUserById(u.auth_user_id, { ban_duration: revoked ? BAN_FOREVER : "none" });
            return !e;
          } catch {
            return false;
          }
        }),
      );
      failed += results.filter((ok) => !ok).length;
    }
    if ((data ?? []).length < PAGE) break;
  }
  if (failed > 0) {
    console.error("[admin] usuarios sin (des)bloquear en Auth", { tenant_id: tenantId, failed });
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
    await raiseAlert({ kind: "auth.ban_sync", severity: "critical", tenantId, dedupeKey: `ban:${tenantId}:${day}`, meta: { failed } }).catch(() => {});
  }
  return failed;
}

/**
 * Reaplica en Auth el bloqueo que corresponde al estado actual de la ONG (suspendida o cancelada: todos bloqueados; activa:
 * desbloqueados, salvo los deshabilitados por la ONG). Idempotente; es el reintento del panel tras una alerta `auth.ban_sync`.
 * En alta (`provisioning`) no toca nada. Exige la capacidad `tenants:write`.
 */
export async function resyncTenantBans(actor: Actor, tenantId: string): Promise<number> {
  assertCan(actor, "tenants:write");
  assertOperable(tenantId);
  const { data } = await createPlatformClient().from("tenants").select("status").eq("id", tenantId).maybeSingle();
  const status = (data as { status?: string } | null)?.status;
  if (!status) throw new Error("tenant_not_found");
  if (status === "provisioning") return 0;
  return applyBans(tenantId, status !== "active");
}

/**
 * Avisa por correo al Presidente de la ONG que se suspendió o canceló. NUNCA lanza ni cambia el resultado del cambio de
 * estado: cualquier falla (sin Presidente, sin correo, el envío) solo se registra, sin direcciones ni motivo.
 * El texto es genérico: el motivo interno no sale de la plataforma.
 */
async function notifyPresident(tenantId: string, status: "suspended" | "cancelled"): Promise<void> {
  try {
    const db = createPlatformClient();
    const [t, p] = await Promise.all([
      db.from("tenants").select("name").eq("id", tenantId).maybeSingle(),
      db.from("profiles").select("id").eq("tenant_id", tenantId).eq("role", "presidente").eq("active", true),
    ]);
    const name = (t.data as { name?: string } | null)?.name;
    const ids = ((p.data as { id: string }[] | null) ?? []).map((r) => r.id);
    if (!name || ids.length === 0) return;
    const u = await db.from("tenant_users").select("login_email").eq("tenant_id", tenantId).in("auth_user_id", ids);
    const mail = tenantStatusEmail({ orgName: name, status });
    for (const row of (u.data as { login_email: string | null }[] | null) ?? []) {
      if (!row.login_email) continue;
      const r = await getMailer().send({ to: row.login_email, fromName: name, ...mail });
      if (!r.ok) console.error("[admin] no se pudo avisar el cambio de estado a un Presidente", { tenant_id: tenantId, status });
    }
  } catch {
    console.error("[admin] falló el aviso del cambio de estado", { tenant_id: tenantId, status });
  }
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
  assertCan(actor, "tenants:write");
  assertOperable(tenantId);
  if (!UUID.test(tenantId)) throw new Error("tenant_not_found");
  const why = reason.trim();
  if (!why) throw new Error("reason_required");
  assertAuditReasonSafe(why); // antes del cambio: el motivo se guarda en tenants y en la auditoría
  const db = createPlatformClient();
  const before = await db.from("tenants").select("status").eq("id", tenantId).maybeSingle();
  const from = (before.data as { status?: string } | null)?.status;
  if (!from) throw new Error("tenant_not_found");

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
    // El estado ya cambió: pase lo que pase con la auditoría, se olvidan los cachés de ESTE proceso (las demás instancias
    // se enteran por vencimiento, 10 a 30 s; la RLS corta los datos al instante en todas) y se sincroniza el bloqueo de Auth.
    invalidateTenantCaches(tenantId);
    await applyBans(tenantId, to !== "active");
    if ((to === "suspended" || to === "cancelled") && from !== to) await notifyPresident(tenantId, to);
  }
}

type PlanRow = {
  id: string;
  name: string;
  messages_month: number | null;
  nlu_month: number | null;
  hard_block: boolean;
  staff_max: number | null;
  members_max: number | null;
  storage_mb: number | null;
};

/** Asigna el plan y copia sus topes a tenant_limits (los que usa usage_bump). */
export async function assignPlan(actor: Actor, tenantId: string, planId: string): Promise<void> {
  assertCan(actor, "tenants:write");
  assertOperable(tenantId);
  await assertWritable(tenantId);
  const db = createPlatformClient();
  const { data } = await db.from("plans").select("id, name, messages_month, nlu_month, hard_block, staff_max, members_max, storage_mb").eq("id", planId).eq("active", true).maybeSingle();
  const plan = data as PlanRow | null;
  if (!plan) throw new Error("plan_not_found");
  const lim = await db
    .from("tenant_limits")
    .upsert(
      {
        tenant_id: tenantId,
        messages_month: plan.messages_month,
        nlu_month: plan.nlu_month,
        hard_block: plan.hard_block,
        staff_max: plan.staff_max,
        members_max: plan.members_max,
        storage_mb: plan.storage_mb,
      },
      { onConflict: "tenant_id" },
    );
  if (lim.error) throw new Error("plan_assign_failed");
  const t = await db.from("tenants").update({ plan_id: plan.id }).eq("id", tenantId);
  if (t.error) throw new Error("plan_assign_failed");
  invalidateTenantCaches(tenantId);
  await recordAudit({ actor, tenantId, action: "tenant.plan.assign", meta: { plan_id: plan.id, plan: plan.name } });
}

export type PlanInput = {
  id?: string;
  name: string;
  messagesMonth: number | null;
  nluMonth: number | null;
  hardBlock: boolean;
  staffMax: number | null;
  membersMax: number | null;
  storageMb: number | null;
  active?: boolean;
};

const validCap = (n: number | null) => n === null || (Number.isInteger(n) && n >= 0 && n <= 2_147_483_647);

export async function upsertPlan(actor: Actor, input: PlanInput): Promise<void> {
  assertCan(actor, "plans:write");
  const name = input.name.trim();
  if (!name || !validCap(input.messagesMonth) || !validCap(input.nluMonth) || !validCap(input.staffMax) || !validCap(input.membersMax) || !validCap(input.storageMb)) throw new Error("plan_invalid");
  const row = {
    ...(input.id ? { id: input.id } : {}),
    name,
    messages_month: input.messagesMonth,
    nlu_month: input.nluMonth,
    hard_block: input.hardBlock,
    staff_max: input.staffMax,
    members_max: input.membersMax,
    storage_mb: input.storageMb,
    active: input.active ?? true,
  };
  const { error } = await createPlatformClient().from("plans").upsert(row, { onConflict: input.id ? "id" : "name" });
  if (error) throw new Error("plan_save_failed");
  await recordAudit({ actor, action: input.id ? "plan.update" : "plan.create",
    meta: {
      plan: name,
      messages_month: input.messagesMonth ?? "sin tope",
      nlu_month: input.nluMonth ?? "sin tope",
      staff_max: input.staffMax ?? "sin tope",
      members_max: input.membersMax ?? "sin tope",
      storage_mb: input.storageMb ?? "sin tope",
    },
  });
}

export type LimitsInput = {
  messagesMonth: number | null;
  nluMonth: number | null;
  hardBlock: boolean;
  staffMax: number | null;
  membersMax: number | null;
  storageMb: number | null;
};

/** Tope propio de una ONG (pisa lo copiado del plan hasta la próxima asignación). */
export async function setTenantLimitsOverride(actor: Actor, tenantId: string, limits: LimitsInput): Promise<void> {
  assertCan(actor, "tenants:write");
  assertOperable(tenantId);
  if (![limits.messagesMonth, limits.nluMonth, limits.staffMax, limits.membersMax, limits.storageMb].every(validCap)) throw new Error("limits_invalid");
  await assertWritable(tenantId);
  const { error } = await createPlatformClient()
    .from("tenant_limits")
    .upsert(
      {
        tenant_id: tenantId,
        messages_month: limits.messagesMonth,
        nlu_month: limits.nluMonth,
        hard_block: limits.hardBlock,
        staff_max: limits.staffMax,
        members_max: limits.membersMax,
        storage_mb: limits.storageMb,
      },
      { onConflict: "tenant_id" },
    );
  if (error) throw new Error("limits_save_failed");
  await recordAudit({ actor, tenantId, action: "tenant.limits.override", meta: {
      messages_month: limits.messagesMonth ?? "sin tope",
      nlu_month: limits.nluMonth ?? "sin tope",
      hard_block: limits.hardBlock,
      staff_max: limits.staffMax ?? "sin tope",
      members_max: limits.membersMax ?? "sin tope",
      storage_mb: limits.storageMb ?? "sin tope",
    },
  });
}

export type PlanRecord = {
  id: string;
  name: string;
  messagesMonth: number | null;
  nluMonth: number | null;
  hardBlock: boolean;
  staffMax: number | null;
  membersMax: number | null;
  storageMb: number | null;
  active: boolean;
};

/** Planes (todos, activos o no) para el panel; solo lectura. */
export async function listPlans(): Promise<PlanRecord[]> {
  const { data, error } = await createPlatformClient().from("plans").select("id, name, messages_month, nlu_month, hard_block, staff_max, members_max, storage_mb, active").order("name");
  if (error) throw new Error("plans_read_failed");
  return (data ?? []).map((p) => ({ id: p.id, name: p.name, messagesMonth: p.messages_month, nluMonth: p.nlu_month, hardBlock: p.hard_block, staffMax: p.staff_max, membersMax: p.members_max, storageMb: p.storage_mb, active: p.active }));
}
