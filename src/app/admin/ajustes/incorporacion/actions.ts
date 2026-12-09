"use server";

import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import {
  INCORPORACION_PLAN_KEY,
  PLAN_LIMITS,
  parsePlan,
  type IncorporacionPlan,
} from "@/lib/incorporacion/plan";

type SaveResult = { ok: boolean; error?: string; fieldErrors?: Record<string, string> };

export async function getPlan(): Promise<IncorporacionPlan> {
  const { tenantId } = await requirePermission("ajustes");
  const { data, error } = await getTenantDb(tenantId)
    .from("business_settings")
    .select("value")
    .eq("key", INCORPORACION_PLAN_KEY)
    .maybeSingle();
  if (error) console.error("[ajustes] getPlan falló", error);
  return parsePlan(data?.value);
}

const montoInvalido = (n: number | null): boolean =>
  n !== null && (typeof n !== "number" || !Number.isFinite(n) || n <= 0 || n > PLAN_LIMITS.montoMax);

export async function savePlan(input: IncorporacionPlan): Promise<SaveResult> {
  const { tenantId } = await requirePermission("ajustes");

  // parsePlan descarta en silencio lo inválido: acá se avisa en vez de perder lo que escribió la persona.
  const fieldErrors: Record<string, string> = {};
  // Alta y membresía mensual son obligatorias: con ellas el bot y el tablero de Incorporación responden el plan.
  if (input.alta_monto == null || montoInvalido(input.alta_monto)) fieldErrors.alta_monto = "Ingresá un monto mayor a cero: es obligatorio.";
  if (input.expensa_monto == null || montoInvalido(input.expensa_monto)) fieldErrors.expensa_monto = "Ingresá un monto mayor a cero: es obligatorio.";
  if ((input.mensaje ?? "").trim().length > PLAN_LIMITS.mensaje) fieldErrors.mensaje = `Hasta ${PLAN_LIMITS.mensaje} caracteres.`;
  for (const [step, days] of Object.entries(input.vencimientos_dias ?? {})) {
    if (!Number.isInteger(days) || days < PLAN_LIMITS.diasMin || days > PLAN_LIMITS.diasMax) {
      fieldErrors[`vencimientos_dias.${step}`] = `Entre ${PLAN_LIMITS.diasMin} y ${PLAN_LIMITS.diasMax} días.`;
    }
  }
  if (Object.keys(fieldErrors).length > 0) return { ok: false, error: "datos_invalidos", fieldErrors };

  const value = parsePlan(input);
  const { error } = await getTenantDb(tenantId)
    .from("business_settings")
    .upsert(
      { tenant_id: tenantId, key: INCORPORACION_PLAN_KEY, value, updated_at: new Date().toISOString() },
      { onConflict: "tenant_id,key" },
    );
  if (error) {
    console.error("[ajustes] savePlan falló", error);
    return { ok: false, error: "error_guardar" };
  }
  return { ok: true };
}
