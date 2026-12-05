import "server-only";
import { createPlatformClient } from "@/lib/platform/db";
import type { PlatformRole } from "@/lib/platform/auth";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { getTenantDetail } from "./admin";
import { listAlerts } from "./alerts";
import { assertAuditReasonSafe, recordAudit } from "./audit";
import { can } from "./capability-table";

// Soporte de solo lectura con acceso temporal (Fase 6). Apagado por defecto: la ONG (su Presidente) lo habilita; un
// superadmin con capacidad pide un acceso de hasta 60 minutos, con motivo, y mientras dure ve un diagnóstico. El
// diagnóstico NUNCA devuelve registros de negocio (socios, pacientes, mensajes, documentos): solo estado, plan, topes,
// consumo, integraciones conectadas o no, conteos por tabla, alertas abiertas y usuarios con su email y rol.
// Tablas de plataforma: se leen y escriben con el cliente de plataforma y el tenantId explícito.

export const MAX_GRANT_MINUTES = 60;
/** Ventana de la auditoría de lecturas del diagnóstico: una fila por acceso y minuto. */
const DIAGNOSTICS_AUDIT_WINDOW_MS = 60_000;
const MIN_REASON = 10;
const MAX_REASON = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SupportCode = "support_disabled" | "grant_invalid" | "minutes_invalid" | "reason_invalid" | "tenant_not_found";
const MESSAGES: Record<SupportCode, string> = {
  support_disabled: "La ONG no habilitó el acceso de soporte.",
  grant_invalid: "El acceso de soporte no existe, venció o fue revocado.",
  minutes_invalid: `La duración tiene que ser un número entero de minutos, de 1 a ${MAX_GRANT_MINUTES}.`,
  reason_invalid: `El motivo es obligatorio (entre ${MIN_REASON} y ${MAX_REASON} caracteres).`,
  tenant_not_found: "No se encontró la ONG.",
};

/** Error con mensaje listo para mostrar (es-AR). */
export class SupportError extends Error {
  constructor(readonly code: SupportCode) {
    super(MESSAGES[code]);
    this.name = "SupportError";
  }
}

type Actor = { id: string; role: PlatformRole };

function assertTenant(tenantId: string): string {
  if (typeof tenantId !== "string" || !UUID.test(tenantId)) throw new SupportError("tenant_not_found");
  const id = tenantId.toLowerCase();
  if (id === PLATFORM_TENANT_ID) throw new SupportError("tenant_not_found");
  return id;
}
function assertGrantId(id: string): string {
  if (typeof id !== "string" || !UUID.test(id)) throw new SupportError("grant_invalid");
  return id.toLowerCase();
}
function assertCan(actor: Actor, cap: "support:read" | "support:invite"): void {
  if (!can(actor.role, cap)) throw new Error("forbidden");
}

export async function isSupportEnabled(tenantId: string): Promise<boolean> {
  const id = assertTenant(tenantId);
  const { data, error } = await createPlatformClient().from("support_access_settings").select("enabled").eq("tenant_id", id).maybeSingle();
  if (error) throw new Error("support_read_failed");
  return data?.enabled === true;
}

/** Acción de la ONG (el tenantId sale de la sesión): habilita o deshabilita el soporte. Al deshabilitar, revoca los accesos vigentes. */
export async function setSupportEnabled(tenantId: string, enabled: boolean, actorId: string): Promise<void> {
  const id = assertTenant(tenantId);
  const db = createPlatformClient();
  const now = new Date().toISOString();
  const up = await db.from("support_access_settings").upsert({ tenant_id: id, enabled, updated_at: now, updated_by: actorId }, { onConflict: "tenant_id" });
  if (up.error) throw new Error("support_save_failed");
  if (!enabled) {
    const rv = await db.from("support_access_grants").update({ revoked_at: now }).eq("tenant_id", id).is("revoked_at", null);
    if (rv.error) throw new Error("support_save_failed");
  }
  await recordAudit({ actor: { id: actorId, role: "ong" }, tenantId: id, action: enabled ? "support.enable" : "support.disable" });
}

export type SupportGrant = { id: string; adminId: string; reason: string; grantedAt: string; expiresAt: string; revokedAt: string | null; active: boolean };

/** Accesos de ESA ONG (los más nuevos primero). El Presidente ve quién, por qué, cuándo y hasta cuándo. */
export async function listSupportGrants(tenantId: string): Promise<SupportGrant[]> {
  const id = assertTenant(tenantId);
  const { data, error } = await createPlatformClient()
    .from("support_access_grants")
    .select("id, admin_id, reason, granted_at, expires_at, revoked_at")
    .eq("tenant_id", id)
    .order("granted_at", { ascending: false })
    .limit(50);
  if (error) throw new Error("support_read_failed");
  const now = Date.now();
  return (data ?? []).map((g) => ({
    id: g.id,
    adminId: g.admin_id,
    reason: g.reason,
    grantedAt: g.granted_at,
    expiresAt: g.expires_at,
    revokedAt: g.revoked_at,
    active: g.revoked_at === null && new Date(g.expires_at).getTime() > now,
  }));
}

export async function requestSupportGrant(actor: Actor, tenantId: string, reason: string, minutes: number): Promise<{ grantId: string; expiresAt: string }> {
  assertCan(actor, "support:invite");
  const id = assertTenant(tenantId);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_GRANT_MINUTES) throw new SupportError("minutes_invalid");
  const why = (typeof reason === "string" ? reason : "").trim();
  if (why.length < MIN_REASON || why.length > MAX_REASON) throw new SupportError("reason_invalid");
  assertAuditReasonSafe(why); // antes de guardarlo en el acceso
  const db = createPlatformClient();
  const t = await db.from("tenants").select("id").eq("id", id).maybeSingle();
  if (t.error) throw new Error("support_read_failed");
  if (!t.data) throw new SupportError("tenant_not_found");
  if (!(await isSupportEnabled(id))) throw new SupportError("support_disabled");
  const grantedAt = new Date();
  const expiresAt = new Date(grantedAt.getTime() + minutes * 60_000).toISOString();
  const ins = await db
    .from("support_access_grants")
    .insert({ tenant_id: id, admin_id: actor.id, reason: why, granted_at: grantedAt.toISOString(), expires_at: expiresAt })
    .select("id")
    .single();
  if (ins.error || !ins.data) throw new Error("support_save_failed");
  await recordAudit({ actor, tenantId: id, action: "support.grant.request", reason: why, meta: { grant_id: ins.data.id, minutes } });
  return { grantId: ins.data.id, expiresAt };
}

/** Quién revoca: la ONG (su Presidente, por la sesión) o un superadmin con capacidad. */
export type Revoker = { kind: "ong"; userId: string } | { kind: "platform"; actor: Actor };

export async function revokeSupportGrant(by: Revoker, tenantId: string, grantId: string): Promise<void> {
  if (by.kind === "platform") assertCan(by.actor, "support:invite");
  const id = assertTenant(tenantId);
  const gid = assertGrantId(grantId);
  const { data, error } = await createPlatformClient()
    .from("support_access_grants")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", gid)
    .eq("tenant_id", id)
    .is("revoked_at", null)
    .select("id");
  if (error) throw new Error("support_save_failed");
  if (!data || data.length === 0) throw new SupportError("grant_invalid"); // ajeno, inexistente o ya revocado: igual de opaco
  await recordAudit({ actor: by.kind === "ong" ? { id: by.userId, role: "ong" } : by.actor, tenantId: id, action: "support.grant.revoke", meta: { grant_id: gid } });
}

/** Tablas de las que se informa SOLO la cantidad de filas (nunca su contenido). */
export const SUPPORT_COUNT_TABLES = ["members", "contacts", "leads", "conversations", "appointments", "reprocann_cases", "dispensations", "doctors", "finance_movements"] as const;

export type SupportDiagnostics = {
  grant: { id: string; expiresAt: string };
  tenant: { status: string; plan: string | null; createdAt: string };
  limits: { messagesMonth: number | null; nluMonth: number | null; hardBlock: boolean } | null;
  usage: Array<{ metric: string; monthTotal: number; limit: number | null }>;
  integrations: Array<{ provider: string; status: string }>;
  counts: Array<{ table: string; count: number }>;
  openAlerts: Array<{ kind: string; severity: string; count: number }>;
  users: Array<{ email: string; role: string; disabled: boolean }>;
};

/** Claves que puede tener un diagnóstico (el test estructural las compara con las devueltas). Ninguna es de negocio. */
export const DIAGNOSTICS_KEYS: readonly string[] = [
  "grant", "id", "expiresAt", "tenant", "status", "plan", "createdAt", "limits", "messagesMonth", "nluMonth", "hardBlock", "usage", "metric",
  "monthTotal", "limit", "integrations", "provider", "counts", "table", "count", "openAlerts", "kind", "severity", "users", "email", "role", "disabled",
];

export async function getSupportDiagnostics(actor: Actor, tenantId: string, grantId: string): Promise<SupportDiagnostics> {
  assertCan(actor, "support:read");
  const id = assertTenant(tenantId);
  const gid = assertGrantId(grantId);
  const db = createPlatformClient();
  // el acceso tiene que ser de ESTA ONG, de este superadmin, vigente y sin revocar; y la ONG tiene que seguir habilitándolo
  const g = await db
    .from("support_access_grants")
    .select("id, expires_at")
    .eq("id", gid)
    .eq("tenant_id", id)
    .eq("admin_id", actor.id)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (g.error) throw new Error("support_read_failed");
  if (!g.data || !(await isSupportEnabled(id))) throw new SupportError("grant_invalid");
  // la lectura se audita ANTES de devolver (si la auditoría falla, no se entrega nada), pero una sola vez por acceso y
  // minuto: refrescar el diagnóstico dentro del minuto reutiliza la auditoría ya escrita (se consulta en la base, así
  // vale entre instancias).
  const since = new Date(Date.now() - DIAGNOSTICS_AUDIT_WINDOW_MS).toISOString();
  const recent = await db
    .from("platform_audit_log")
    .select("id")
    .eq("action", "support.diagnostics.read")
    .eq("tenant_id", id)
    .eq("meta->>grant_id", gid)
    .gt("at", since)
    .limit(1);
  if (recent.error) throw new Error("support_read_failed");
  if ((recent.data ?? []).length === 0) {
    await recordAudit({ actor, tenantId: id, action: "support.diagnostics.read", meta: { grant_id: gid } });
  }

  const tenant = await getTenantDetail(id);
  if (!tenant) throw new SupportError("tenant_not_found");
  const [integrations, counts, alerts, members, profiles] = await Promise.all([
    db.from("tenant_integrations").select("provider, status").eq("tenant_id", id),
    Promise.all(
      SUPPORT_COUNT_TABLES.map(async (table) => {
        const r = await db.from(table).select("*", { count: "exact", head: true }).eq("tenant_id", id);
        if (r.error) throw new Error("support_read_failed");
        return { table: String(table), count: r.count ?? 0 };
      }),
    ),
    listAlerts({ tenantId: id, open: true, limit: 50 }),
    db.from("tenant_users").select("auth_user_id, login_email, disabled_at").eq("tenant_id", id).order("login_email").limit(500),
    db.from("profiles").select("id, role").eq("tenant_id", id).limit(500),
  ]);
  if (integrations.error || members.error || profiles.error) throw new Error("support_read_failed");
  const roleOf = new Map((profiles.data ?? []).map((p) => [p.id, String(p.role)]));
  return {
    grant: { id: gid, expiresAt: g.data.expires_at },
    tenant: { status: tenant.status, plan: tenant.plan?.name ?? null, createdAt: tenant.createdAt },
    limits: tenant.limits ? { messagesMonth: tenant.limits.messagesMonth, nluMonth: tenant.limits.nluMonth, hardBlock: tenant.limits.hardBlock } : null,
    usage: tenant.usage.map((u) => ({ metric: u.metric, monthTotal: u.monthTotal, limit: u.limit })),
    integrations: (integrations.data ?? []).map((i) => ({ provider: String(i.provider), status: String(i.status) })),
    counts,
    openAlerts: alerts.map((a) => ({ kind: a.kind, severity: a.severity, count: a.count })),
    users: (members.data ?? []).map((m) => ({ email: m.login_email, role: roleOf.get(m.auth_user_id) ?? "sin rol", disabled: m.disabled_at !== null })),
  };
}
