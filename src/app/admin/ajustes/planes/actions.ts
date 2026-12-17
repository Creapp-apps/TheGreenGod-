"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { parsePermanencia, PERMANENCIA_KEY, PLANS_SETTINGS_KEY, validarPlanes, type PermanenciaStep, type Plan } from "@/lib/paciente/plans";
import { loadPlans } from "@/lib/paciente/plans-store";

type SaveResult = { ok: boolean; error?: string; fieldErrors?: Record<string, string> };

export type GeneticaOpcion = { id: string; nombre: string; publicada: boolean };

export async function getPlanes(): Promise<Plan[]> {
  const { tenantId } = await requirePermission("ajustes");
  return loadPlans(getTenantDb(tenantId));
}

/** Todas las genéticas de la ONG (también las sin publicar), para tildar cuáles incluye cada plan. */
export async function getGeneticasParaPlanes(): Promise<GeneticaOpcion[]> {
  const { tenantId } = await requirePermission("ajustes");
  const { data } = await getTenantDb(tenantId).from("strains").select("id,name,published").order("name");
  return ((data ?? []) as unknown as { id: string; name: string; published: boolean }[]).map((s) => ({ id: s.id, nombre: s.name, publicada: !!s.published }));
}

/**
 * Guarda la lista completa de planes (crear, editar, ordenar y borrar son un solo guardado). Solo el presidente (permiso `ajustes`).
 * El orden recibido es el orden en que se muestran. Una lista vacía es válida: no se ofrece ningún plan.
 */
export async function guardarPlanes(input: unknown): Promise<SaveResult> {
  const { tenantId } = await requirePermission("ajustes");
  const db = getTenantDb(tenantId);
  const { data: rows } = await db.from("strains").select("id");
  const ids = new Set(((rows ?? []) as { id: string }[]).map((r) => r.id));
  const checked = validarPlanes(input, ids);
  if (!checked.ok) return { ok: false, error: "datos_invalidos", fieldErrors: checked.fieldErrors };
  const { error } = await db
    .from("business_settings")
    .upsert({ tenant_id: tenantId, key: PLANS_SETTINGS_KEY, value: checked.plans, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,key" });
  if (error) {
    console.error("[ajustes] guardarPlanes falló", error);
    return { ok: false, error: "error_guardar" };
  }
  revalidatePath("/admin/ajustes/planes");
  revalidatePath("/admin/catalogo");
  revalidatePath("/paciente");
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
