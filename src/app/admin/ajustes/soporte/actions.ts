"use server";

import { requirePermission } from "@/lib/auth/roles";
import { revokeSupportGrant, setSupportEnabled } from "@/lib/platform/support";
import { rethrowTenantDenial } from "@/lib/tenant/request-db";
import { GENERIC_FAILED, NOT_FOUND } from "./messages";

// Solo Presidente (permiso `soporte`). Cada action pide el permiso ANTES de leer el input; el tenantId sale SOLO de
// requirePermission (sesión verificada): cualquier tenantId que venga del cliente no existe para estas actions.

export type SupportActionResult = { ok: true } | { ok: false; error: string };

export async function setSupportEnabledAction(enabled: boolean): Promise<SupportActionResult> {
  const p = await requirePermission("soporte");
  if (typeof enabled !== "boolean") return { ok: false, error: GENERIC_FAILED };
  try {
    await setSupportEnabled(p.tenantId, enabled, p.id);
    return { ok: true };
  } catch (e) {
    rethrowTenantDenial(e);
    console.error("[soporte] no se pudo guardar", { tenant_id: p.tenantId });
    return { ok: false, error: GENERIC_FAILED };
  }
}

export async function revokeSupportGrantAction(grantId: string): Promise<SupportActionResult> {
  const p = await requirePermission("soporte");
  try {
    await revokeSupportGrant({ kind: "ong", userId: p.id }, p.tenantId, grantId);
    return { ok: true };
  } catch (e) {
    rethrowTenantDenial(e);
    // un acceso de otra ONG, inexistente o ya revocado responden igual
    if (e instanceof Error && e.name === "SupportError") return { ok: false, error: NOT_FOUND };
    console.error("[soporte] no se pudo revocar", { tenant_id: p.tenantId });
    return { ok: false, error: GENERIC_FAILED };
  }
}
