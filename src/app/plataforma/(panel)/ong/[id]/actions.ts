"use server";

import { revalidatePath } from "next/cache";
import { assignPlan, changeTenantStatus, getTenantDetail, resyncTenantBans, setTenantLimitsOverride, type TenantStatus } from "@/lib/platform/admin";
import { raiseAlert } from "@/lib/platform/alerts";
import { recordAudit } from "@/lib/platform/audit";
import { requirePlatformCapability } from "@/lib/platform/capabilities";
import { exportTenant } from "@/lib/platform/export";
import { actionError, capOf, INVALID_TENANT, MIN_REASON, parseTenantId, text } from "@/lib/platform/panel-input";

// Acciones del detalle de una ONG. Cada una: capacidad primero (sin ella, 404 antes de leer nada del input), después el
// UUID, después se vuelve a leer la ONG del servidor (el slug o el nombre que mande el cliente no cuentan), actúa y audita.

export type ActionResult = { ok: true; message?: string; urls?: string[]; expiresAt?: string } | { ok: false; error: string };

const TARGETS = ["active", "suspended", "cancelled"] as const;
type Target = (typeof TARGETS)[number];
const ALLOWED_FROM: Record<Target, readonly TenantStatus[]> = { active: ["suspended", "cancelled"], suspended: ["active"], cancelled: ["active", "suspended"] };
const DONE: Record<Target, string> = { active: "La ONG quedó reactivada.", suspended: "La ONG quedó suspendida.", cancelled: "La ONG quedó cancelada." };

const refresh = () => revalidatePath("/plataforma", "layout");

export async function changeStatusAction(_prev: ActionResult | undefined, formData: FormData): Promise<ActionResult> {
  const admin = await requirePlatformCapability("tenants:write");
  const id = parseTenantId(formData.get("tenantId"));
  if (!id) return { ok: false, error: INVALID_TENANT };
  const to = text(formData, "to") as Target;
  if (!TARGETS.includes(to)) return { ok: false, error: "El estado pedido no es válido." };
  const tenant = await getTenantDetail(id);
  if (!tenant) return { ok: false, error: "No se encontró la ONG." };
  const reason = text(formData, "reason");
  if (reason.length < MIN_REASON) return { ok: false, error: `El motivo es obligatorio (al menos ${MIN_REASON} caracteres).` };
  if (text(formData, "confirmSlug") !== tenant.slug) return { ok: false, error: "Para confirmar, escribí la dirección (slug) de la ONG tal cual." };
  if (!ALLOWED_FROM[to].includes(tenant.status)) return { ok: false, error: "La ONG no está en un estado que admita ese cambio." };
  // una cancelada solo se reactiva dentro del plazo de retención (después la purga la puede tomar en cualquier momento)
  if (to === "active" && tenant.status === "cancelled" && !(tenant.purgeAfter && new Date(tenant.purgeAfter).getTime() > Date.now())) {
    return { ok: false, error: "El plazo de retención ya venció: la ONG no se puede reactivar." };
  }
  let retentionDays: number | undefined;
  if (to === "cancelled") {
    const raw = text(formData, "retentionDays") || "90";
    retentionDays = /^\d{1,3}$/.test(raw) ? Number(raw) : Number.NaN;
    if (!Number.isInteger(retentionDays) || retentionDays < 30 || retentionDays > 365) return { ok: false, error: "La retención tiene que ser de 30 a 365 días." };
  }
  try {
    await changeTenantStatus(admin, id, to, reason, retentionDays);
  } catch (e) {
    return { ok: false, error: actionError(e) };
  }
  refresh();
  return { ok: true, message: DONE[to] };
}

export async function assignPlanAction(_prev: ActionResult | undefined, formData: FormData): Promise<ActionResult> {
  const admin = await requirePlatformCapability("tenants:write");
  const id = parseTenantId(formData.get("tenantId"));
  const planId = parseTenantId(formData.get("planId"));
  if (!id) return { ok: false, error: INVALID_TENANT };
  if (!planId) return { ok: false, error: "El plan indicado no es válido." };
  if (!(await getTenantDetail(id))) return { ok: false, error: "No se encontró la ONG." };
  try {
    await assignPlan(admin, id, planId);
  } catch (e) {
    return { ok: false, error: actionError(e) };
  }
  refresh();
  return { ok: true, message: "Plan asignado: los topes se copiaron a la ONG." };
}

export async function setLimitsAction(_prev: ActionResult | undefined, formData: FormData): Promise<ActionResult> {
  const admin = await requirePlatformCapability("tenants:write");
  const id = parseTenantId(formData.get("tenantId"));
  if (!id) return { ok: false, error: INVALID_TENANT };
  const messagesMonth = capOf(text(formData, "messagesMonth"));
  const nluMonth = capOf(text(formData, "nluMonth"));
  const staffMax = capOf(text(formData, "staffMax"));
  const membersMax = capOf(text(formData, "membersMax"));
  const storageMb = capOf(text(formData, "storageMb"));
  if ([messagesMonth, nluMonth, staffMax, membersMax, storageMb].some(Number.isNaN)) return { ok: false, error: "Los topes tienen que ser números enteros o quedar vacíos (sin tope)." };
  if (!(await getTenantDetail(id))) return { ok: false, error: "No se encontró la ONG." };
  try {
    await setTenantLimitsOverride(admin, id, { messagesMonth, nluMonth, staffMax, membersMax, storageMb, hardBlock: formData.get("hardBlock") === "on" });
  } catch (e) {
    return { ok: false, error: actionError(e) };
  }
  refresh();
  return { ok: true, message: "Topes propios guardados." };
}

/** Exporta los datos de la ONG y devuelve el enlace firmado (se muestra una sola vez; no se guarda en ningún lado). */
export async function exportTenantAction(_prev: ActionResult | undefined, formData: FormData): Promise<ActionResult> {
  const admin = await requirePlatformCapability("tenants:write");
  const id = parseTenantId(formData.get("tenantId"));
  if (!id) return { ok: false, error: INVALID_TENANT };
  if (!(await getTenantDetail(id))) return { ok: false, error: "No se encontró la ONG." };
  try {
    const r = await exportTenant(admin, id);
    return {
      ok: true,
      message: `Exportación lista: ${r.tables} tablas y ${r.files} archivos en ${r.parts.length} ${r.parts.length === 1 ? "parte" : "partes"}.`,
      urls: r.parts.map((p) => p.signedUrl),
      expiresAt: r.expiresAt,
    };
  } catch (e) {
    return { ok: false, error: actionError(e) };
  }
}

/** Reintenta el bloqueo de sesiones en Auth según el estado actual de la ONG (tras una alerta auth.ban_sync). */
export async function resyncBansAction(_prev: ActionResult | undefined, formData: FormData): Promise<ActionResult> {
  const admin = await requirePlatformCapability("tenants:write");
  const id = parseTenantId(formData.get("tenantId"));
  if (!id) return { ok: false, error: INVALID_TENANT };
  if (!(await getTenantDetail(id))) return { ok: false, error: "No se encontró la ONG." };
  try {
    const failed = await resyncTenantBans(admin, id);
    // el bloqueo ya se sincronizó: si la auditoría falla se avisa por alerta, sin tapar el resultado
    await recordAudit({ actor: admin, tenantId: id, action: "tenant.bans.resync", meta: { failed } }).catch(() =>
      raiseAlert({ kind: "audit.failed", severity: "warning", tenantId: id, dedupeKey: `audit:resync:${id}` }).catch(() => {}),
    );
    refresh();
    return failed > 0
      ? { ok: false, error: `Quedaron ${failed} usuarios sin actualizar en el bloqueo de sesiones. Probá de nuevo en unos minutos.` }
      : { ok: true, message: "Bloqueo de sesiones sincronizado." };
  } catch (e) {
    return { ok: false, error: actionError(e) };
  }
}
