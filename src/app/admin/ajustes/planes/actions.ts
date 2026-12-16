"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { parsePermanencia, parsePlans, PERMANENCIA_KEY, PLANS_SETTINGS_KEY, type PermanenciaStep, type Plan } from "@/lib/paciente/plans";

type SaveResult = { ok: boolean; error?: string; fieldErrors?: Record<string, string> };

export async function getPlanes(): Promise<Plan[]> {
  const { tenantId } = await requirePermission("ajustes");
  const { data } = await getTenantDb(tenantId).from("business_settings").select("value").eq("key", PLANS_SETTINGS_KEY).maybeSingle();
  return parsePlans((data as { value?: unknown } | null)?.value);
}

/** Guarda nombre, gramos, cuota y beneficios de cada plan. La cuota vacía = el plan no se ofrece. */
export async function guardarPlanes(input: Plan[]): Promise<SaveResult> {
  const { tenantId } = await requirePermission("ajustes");
  const fieldErrors: Record<string, string> = {};
  for (const p of Array.isArray(input) ? input : []) {
    if (!p || typeof p.slug !== "string") continue;
    if (typeof p.nombre !== "string" || !p.nombre.trim() || p.nombre.trim().length > 40) fieldErrors[`${p.slug}.nombre`] = "Poné un nombre (hasta 40 caracteres).";
    if (typeof p.gramos !== "number" || !Number.isFinite(p.gramos) || p.gramos <= 0 || p.gramos > 40 || Math.round(p.gramos * 2) !== p.gramos * 2) fieldErrors[`${p.slug}.gramos`] = "Entre 0,5 y 40 g, de a 0,5.";
    if (p.cuota !== null && (typeof p.cuota !== "number" || !Number.isFinite(p.cuota) || p.cuota <= 0 || p.cuota > 100_000_000)) fieldErrors[`${p.slug}.cuota`] = "Ingresá un monto mayor a cero, o dejalo vacío.";
  }
  if (Object.keys(fieldErrors).length > 0) return { ok: false, error: "datos_invalidos", fieldErrors };
  const value = parsePlans(input).map((p) => ({ slug: p.slug, nombre: p.nombre, gramos: p.gramos, cuota: p.cuota, tono: p.tono, beneficios: p.beneficios }));
  const { error } = await getTenantDb(tenantId)
    .from("business_settings")
    .upsert({ tenant_id: tenantId, key: PLANS_SETTINGS_KEY, value, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,key" });
  if (error) {
    console.error("[ajustes] guardarPlanes falló", error);
    return { ok: false, error: "error_guardar" };
  }
  revalidatePath("/admin/ajustes/planes");
  return { ok: true };
}

export async function getPermanencia(): Promise<PermanenciaStep[]> {
  const { tenantId } = await requirePermission("ajustes");
  const { data } = await getTenantDb(tenantId).from("business_settings").select("value").eq("key", PERMANENCIA_KEY).maybeSingle();
  return parsePermanencia((data as { value?: unknown } | null)?.value);
}

/** Escalones del descuento por permanencia (meses seguidos con plan pagado → % de la cuota). Vacío = sin descuento. */
export async function guardarPermanencia(input: PermanenciaStep[]): Promise<SaveResult> {
  const { tenantId } = await requirePermission("ajustes");
  const list = Array.isArray(input) ? input : [];
  const value = parsePermanencia(list);
  if (value.length !== list.length) return { ok: false, error: "datos_invalidos" };
  const { error } = await getTenantDb(tenantId)
    .from("business_settings")
    .upsert({ tenant_id: tenantId, key: PERMANENCIA_KEY, value, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,key" });
  if (error) {
    console.error("[ajustes] guardarPermanencia falló", error);
    return { ok: false, error: "error_guardar" };
  }
  revalidatePath("/admin/ajustes/planes");
  return { ok: true };
}
