"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { INCORPORACION_PLAN_KEY, parsePlan, type IncorporacionPlan } from "@/lib/incorporacion/plan";
import { countOverdue } from "@/lib/incorporacion/overdue";
import { BOARD_STEPS, CLOSED_STEPS, canMove, isOverdue, type OnboardingStep } from "@/lib/incorporacion/steps";

// Tablero de incorporación de socios. Todo va por getTenantDb con la ONG de la sesión; el permiso se pide ANTES de
// tocar la base. El tablero sigue el estado real del paciente en tres columnas (en proceso, en revisión médica,
// REPROCANN en trámite); una persona entra con «Enviar a incorporaciones» desde su chat.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTES_MAX = 2000;
const PAGE = "/admin/incorporacion";

export type BoardCard = {
  id: string;
  step: OnboardingStep;
  lead_id: string;
  member_id: string | null;
  name: string;
  phone: string | null;
  due_at: string | null;
  step_changed_at: string;
  overdue: boolean;
  assigned_to: string | null;
  notes: string | null;
};

type MoveResult = { ok: boolean; error?: string; needs?: "convertir" };

async function readPlan(db: TenantDb): Promise<IncorporacionPlan> {
  const { data } = await db.from("business_settings").select("value").eq("key", INCORPORACION_PLAN_KEY).maybeSingle();
  return parsePlan(data?.value);
}

export async function getBoardPlan(): Promise<IncorporacionPlan> {
  const { tenantId } = await requirePermission("socios.editar");
  return readPlan(getTenantDb(tenantId));
}

const COLUMNS =
  "id,step,lead_id,member_id,due_at,step_changed_at,assigned_to,notes,lead:leads!member_onboarding_lead_fk(contacts(display_name,phone))";
const CLOSED_LIMIT = 50;

export async function listBoard(): Promise<BoardCard[]> {
  const { tenantId } = await requirePermission("socios.editar");
  const db = getTenantDb(tenantId);
  // Las abiertas (las que se trabajan) se piden aparte de las cerradas: el historial no puede esconder tarjetas nuevas.
  const [open, closed] = await Promise.all([
    db.from("member_onboarding").select(COLUMNS).in("step", [...BOARD_STEPS]).order("step_changed_at", { ascending: true }).limit(500),
    db.from("member_onboarding").select(COLUMNS).in("step", [...CLOSED_STEPS]).order("step_changed_at", { ascending: false }).limit(CLOSED_LIMIT),
  ]);
  if (open.error) console.error("[incorporacion] listBoard (abiertas) falló", open.error);
  if (closed.error) console.error("[incorporacion] listBoard (cerradas) falló", closed.error);
  type Row = Omit<BoardCard, "name" | "phone" | "overdue"> & {
    lead: { contacts: { display_name: string | null; phone: string | null } | null } | null;
  };
  const rows = [
    ...((open.data ?? []) as unknown as Row[]).filter((r) => BOARD_STEPS.includes(r.step)),
    ...((closed.data ?? []) as unknown as Row[]).filter((r) => CLOSED_STEPS.includes(r.step)),
  ];
  const now = new Date();
  return rows.map((r) => ({
    id: r.id,
    step: r.step,
    lead_id: r.lead_id,
    member_id: r.member_id,
    name: r.lead?.contacts?.display_name?.trim() || "Sin nombre",
    phone: r.lead?.contacts?.phone ?? null,
    due_at: r.due_at,
    step_changed_at: r.step_changed_at,
    overdue: isOverdue(r, now),
    assigned_to: r.assigned_to,
    notes: r.notes,
  }));
}

export async function moveCard(id: string, to: OnboardingStep, note?: string): Promise<MoveResult> {
  const { tenantId } = await requirePermission("socios.editar");
  const db = getTenantDb(tenantId);
  const { data: row } = await db.from("member_onboarding").select("id,step").eq("id", id).maybeSingle();
  if (!row) return { ok: false, error: "no_encontrada" };
  const from = row.step as OnboardingStep;

  const verdict = canMove(from, to);
  if (!verdict.ok) return { ok: false, error: verdict.reason };
  // ser socio se marca convirtiendo (tiene su propio diálogo): acá solo se avisa que hay que hacerlo
  if (verdict.needs) return { ok: true, needs: verdict.needs };

  const patch: { step: OnboardingStep; step_changed_at: string; due_at: null; notes?: string } = {
    step: to,
    step_changed_at: new Date().toISOString(),
    due_at: null,
  };
  const cleanNote = note?.trim().slice(0, NOTES_MAX);
  if (cleanNote) patch.notes = cleanNote;

  // solo mueve si la tarjeta sigue en el paso que se leyó (dos pestañas a la vez)
  const { data: moved, error } = await db.from("member_onboarding").update(patch).eq("id", id).eq("step", from).select("id");
  if (error) {
    console.error("[incorporacion] moveCard falló", error);
    return { ok: false, error: "error" };
  }
  if (!moved || (Array.isArray(moved) && moved.length === 0)) return { ok: false, error: "cambio_concurrente" };
  revalidatePath(PAGE);
  return { ok: true };
}

export type SendResult = { ok: boolean; error?: string; step?: OnboardingStep; already?: boolean };

/**
 * «Enviar a incorporaciones» desde el chat: la persona queda «En proceso». Si ya está en el tablero no cambia nada
 * (devuelve en qué columna está); si la habían descartado, vuelve a «En proceso».
 */
export async function sendToOnboarding(leadId: string): Promise<SendResult> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(leadId)) return { ok: false, error: "lead_inexistente" };
  const db = getTenantDb(tenantId);
  const { data: lead } = await db.from("leads").select("id,converted_member_id").eq("id", leadId).maybeSingle();
  if (!lead) return { ok: false, error: "lead_inexistente" };
  if ((lead as { converted_member_id: string | null }).converted_member_id) return { ok: false, error: "ya_es_socio" };

  const { data: existing } = await db.from("member_onboarding").select("id,step").eq("lead_id", leadId).maybeSingle();
  const now = new Date().toISOString();
  if (existing) {
    const step = (existing as { step: OnboardingStep }).step;
    if (BOARD_STEPS.includes(step)) return { ok: true, step, already: true };
    const { error } = await db
      .from("member_onboarding")
      .update({ step: "en_proceso", step_changed_at: now, due_at: null } as never)
      .eq("id", (existing as { id: string }).id);
    if (error) {
      console.error("[incorporacion] sendToOnboarding (reabrir) falló", error);
      return { ok: false, error: "error" };
    }
  } else {
    const { error } = await db.from("member_onboarding").insert({ lead_id: leadId, step: "en_proceso", step_changed_at: now } as never);
    if (error) {
      console.error("[incorporacion] sendToOnboarding falló", error);
      return { ok: false, error: "error" };
    }
  }
  revalidatePath(PAGE);
  revalidatePath("/admin/leads");
  return { ok: true, step: "en_proceso" };
}

/** Columna en la que está un lead dentro de Incorporación (null si todavía no se envió). */
export async function getLeadOnboardingStep(leadId: string): Promise<OnboardingStep | null> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(leadId)) return null;
  const { data } = await getTenantDb(tenantId).from("member_onboarding").select("step").eq("lead_id", leadId).maybeSingle();
  const step = (data as { step: OnboardingStep } | null)?.step ?? null;
  return step && BOARD_STEPS.includes(step) ? step : null;
}

export async function assignCard(id: string, userId: string | null): Promise<{ ok: boolean }> {
  const { tenantId } = await requirePermission("socios.editar");
  const db = getTenantDb(tenantId);
  if (userId !== null) {
    if (!UUID.test(userId)) return { ok: false };
    const { data: user } = await db.from("profiles").select("id").eq("id", userId).maybeSingle();
    if (!user) return { ok: false };
  }
  const { error } = await db.from("member_onboarding").update({ assigned_to: userId }).eq("id", id);
  if (error) return { ok: false };
  revalidatePath(PAGE);
  return { ok: true };
}

export async function updateNotes(id: string, notes: string): Promise<{ ok: boolean }> {
  const { tenantId } = await requirePermission("socios.editar");
  const clean = notes.trim();
  if (clean.length > NOTES_MAX) return { ok: false };
  const { error } = await getTenantDb(tenantId).from("member_onboarding").update({ notes: clean || null }).eq("id", id).select("id");
  if (error) return { ok: false };
  revalidatePath(PAGE);
  return { ok: true };
}

export async function listAssignees(): Promise<{ id: string; full_name: string | null }[]> {
  const { tenantId } = await requirePermission("socios.editar");
  const { data, error } = await getTenantDb(tenantId)
    .from("profiles")
    .select("id,full_name")
    .in("role", ["presidente", "administracion"])
    .order("full_name", { ascending: true });
  if (error) console.error("[incorporacion] listAssignees falló", error);
  return (data ?? []) as { id: string; full_name: string | null }[];
}

/** Cantidad de tarjetas del tablero con el vencimiento pasado (aviso del Panorama). */
export async function countOverdueCards(): Promise<number> {
  const { tenantId } = await requirePermission("socios.editar");
  return countOverdue(tenantId);
}
