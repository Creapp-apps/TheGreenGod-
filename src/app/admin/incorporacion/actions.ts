"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { createServerClient } from "@/lib/supabase/server";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { financeErrorMessage, isIsoDate, parseAmount } from "@/lib/finanzas/rules";
import { INCORPORACION_PLAN_KEY, isPlanConfigured, parsePlan, type IncorporacionPlan } from "@/lib/incorporacion/plan";
import { BOARD_STEPS, CLOSED_STEPS, canMove, dueAt, isOverdue, type OnboardingStep } from "@/lib/incorporacion/steps";

// Tablero de incorporación de socios. Todo va por getTenantDb con la ONG de la sesión; el permiso se pide ANTES de
// tocar la base. El pago del alta usa el RPC con el cliente de sesión (valida can_finance() y created_by = auth.uid()),
// registrado en SESSION_RPC_EXCEPTIONS de src/lib/platform/allowlist.ts.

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
  alta_amount: number | null;
  notes: string | null;
};

type MoveResult = { ok: boolean; error?: string; needs?: "convertir" | "pago_alta" };

async function readPlan(db: TenantDb): Promise<IncorporacionPlan> {
  const { data } = await db.from("business_settings").select("value").eq("key", INCORPORACION_PLAN_KEY).maybeSingle();
  return parsePlan(data?.value);
}

export async function getBoardPlan(): Promise<IncorporacionPlan> {
  const { tenantId } = await requirePermission("socios.editar");
  return readPlan(getTenantDb(tenantId));
}

const COLUMNS =
  "id,step,lead_id,member_id,due_at,step_changed_at,assigned_to,alta_amount,notes,lead:leads!member_onboarding_lead_fk(contacts(display_name,phone))";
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
  type Row = Omit<BoardCard, "name" | "phone" | "overdue" | "alta_amount"> & {
    alta_amount: number | string | null;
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
    alta_amount: r.alta_amount === null ? null : Number(r.alta_amount),
    notes: r.notes,
  }));
}

export async function moveCard(id: string, to: OnboardingStep, note?: string): Promise<MoveResult> {
  const { tenantId } = await requirePermission("socios.editar");
  const db = getTenantDb(tenantId);
  const { data: row } = await db.from("member_onboarding").select("id,step").eq("id", id).maybeSingle();
  if (!row) return { ok: false, error: "no_encontrada" };
  const from = row.step as OnboardingStep;

  const plan = await readPlan(db);
  const verdict = canMove(from, to, isPlanConfigured(plan));
  if (!verdict.ok) return { ok: false, error: verdict.reason };
  // la conversión y el pago tienen su propio camino: acá solo se avisa qué hay que hacer
  if (verdict.needs) return { ok: true, needs: verdict.needs };

  const now = new Date();
  const patch: { step: OnboardingStep; step_changed_at: string; due_at: string | null; notes?: string } = {
    step: to,
    step_changed_at: now.toISOString(),
    due_at: dueAt(to, plan, now)?.toISOString() ?? null,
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

export async function listFinanceAccounts(): Promise<{ id: string; name: string }[]> {
  const { tenantId } = await requirePermission("finanzas");
  const { data } = await getTenantDb(tenantId).from("finance_accounts").select("id,name").order("name");
  return (data ?? []) as { id: string; name: string }[];
}

export async function registerAltaPayment(
  id: string,
  input: { accountId: string; amount: number | string; paidOn?: string; note?: string },
): Promise<{ ok: boolean; error?: string }> {
  const { tenantId } = await requirePermission("finanzas");
  const amount = parseAmount(input.amount);
  if (amount === null) return { ok: false, error: "Ingresá un monto mayor a cero." };
  if (!UUID.test(input.accountId ?? "")) return { ok: false, error: "Elegí una caja." };
  const paidOn = input.paidOn || new Date().toISOString().slice(0, 10);
  if (!isIsoDate(paidOn)) return { ok: false, error: "Elegí la fecha de pago." };

  const { data: row } = await getTenantDb(tenantId).from("member_onboarding").select("member_id,step").eq("id", id).maybeSingle();
  if (!row || !row.member_id || row.step !== "condiciones_aceptadas") {
    return { ok: false, error: "La persona tiene que estar en «Condiciones aceptadas» para registrar el alta." };
  }

  const { error } = await (await createServerClient()).rpc("finance_register_member_alta", {
    p_member_id: row.member_id,
    p_account: input.accountId,
    p_amount: amount,
    p_paid_on: paidOn,
    p_note: input.note?.trim().slice(0, 300) ?? "",
  });
  if (error) {
    console.error("[incorporacion] registerAltaPayment falló", error.code);
    return { ok: false, error: financeErrorMessage(error) };
  }
  revalidatePath(PAGE);
  revalidatePath("/admin/finanzas");
  return { ok: true };
}

export async function startOnboardingForMember(memberId: string): Promise<{ ok: boolean; error?: string }> {
  const { tenantId } = await requirePermission("socios.editar");
  const db = getTenantDb(tenantId);
  const { data: member } = await db.from("members").select("id,source_lead_id").eq("id", memberId).maybeSingle();
  if (!member) return { ok: false, error: "socio_inexistente" };

  const { data: existing } = await db.from("member_onboarding").select("id").eq("member_id", memberId).maybeSingle();
  if (existing) return { ok: true };

  const { data: payments } = await db.from("member_payments").select("id").eq("member_id", memberId).limit(1);
  if (payments && payments.length > 0) return { ok: false, error: "ya_tiene_pagos" };
  if (!member.source_lead_id) return { ok: false, error: "sin_lead" };

  const { error } = await db
    .from("member_onboarding")
    .insert({ lead_id: member.source_lead_id, member_id: memberId, step: "contactada" } as never);
  if (error) {
    console.error("[incorporacion] startOnboardingForMember falló", error);
    return { ok: false, error: "error" };
  }
  revalidatePath(PAGE);
  revalidatePath(`/admin/socios/${memberId}`);
  return { ok: true };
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
  const { data, error } = await getTenantDb(tenantId)
    .from("member_onboarding")
    .select("step,due_at")
    .in("step", [...BOARD_STEPS])
    .limit(500);
  if (error) console.error("[incorporacion] countOverdueCards falló", error);
  const now = new Date();
  return ((data ?? []) as { step: OnboardingStep; due_at: string | null }[]).filter((r) => isOverdue(r, now)).length;
}
