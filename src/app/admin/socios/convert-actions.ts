"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { assertQuota, QuotaError } from "@/lib/usage/quotas";
import type { Database } from "@/types/database.types";
import { canConvertLead } from "@/lib/socios/rules";
import { INCORPORACION_PLAN_KEY, isPlanConfigured, parsePlan } from "@/lib/incorporacion/plan";
import { dueAt } from "@/lib/incorporacion/steps";
import {
  memberErrorCode,
  pickMemberInput,
  resolveContactId,
  splitInput,
} from "@/lib/socios/contacts";
import type { MemberInput } from "./actions";

type Tables = Database["public"]["Tables"];

type ConvertResult = {
  ok: boolean;
  memberId?: string;
  error?: string;
  alreadyConverted?: boolean;
};

// Incorporación de socios (0058): si el lead tiene tarjeta en por_contactar/contactada, la conversión es el paso
// «condiciones aceptadas». Best effort: el socio ya existe, un error acá se loguea y no cambia el resultado.
// Un lead sin tarjeta (otro canal) o con la tarjeta más adelantada queda exactamente como antes.
async function advanceOnboarding(supabase: TenantDb, leadId: string, memberId: string): Promise<void> {
  try {
    const { data: row } = await supabase.from("member_onboarding").select("id,step").eq("lead_id", leadId).maybeSingle();
    const step = (row as { step: string } | null)?.step;
    if (step !== "por_contactar" && step !== "contactada") return;

    const { data: planRow } = await supabase.from("business_settings").select("value").eq("key", INCORPORACION_PLAN_KEY).maybeSingle();
    const plan = parsePlan((planRow as { value?: unknown } | null)?.value);

    // Sin plan no hay condiciones que dejar asentadas: solo se vincula el socio y la tarjeta sigue donde estaba.
    if (!isPlanConfigured(plan)) {
      await supabase.from("member_onboarding").update({ member_id: memberId }).eq("lead_id", leadId);
      return;
    }

    const now = new Date();
    const { error } = await supabase
      .from("member_onboarding")
      .update({
        step: "condiciones_aceptadas",
        step_changed_at: now.toISOString(),
        due_at: dueAt("condiciones_aceptadas", plan, now)?.toISOString() ?? null,
        member_id: memberId,
        terms_accepted_at: now.toISOString(),
        terms_snapshot: plan,
        alta_amount: plan.alta_monto,
      } as never)
      .eq("lead_id", leadId)
      .eq("step", step);
    if (error) {
      console.error("[incorporacion] advanceOnboarding: update de la tarjeta falló", error);
      return;
    }

    // Un socio que ya pagó una expensa no baja a en_alta.
    const { data: payments } = await supabase.from("member_payments").select("id").eq("member_id", memberId).limit(1);
    if (payments && payments.length > 0) return;
    const { error: memberError } = await supabase
      .from("members")
      .update({ status: "en_alta", fee_amount: plan.expensa_monto, fee_period: plan.expensa_periodo })
      .eq("id", memberId);
    if (memberError) console.error("[incorporacion] advanceOnboarding: update del socio falló", memberError);
  } catch (e) {
    console.error("[incorporacion] advanceOnboarding falló", e);
  }
}

export async function convertLeadToMember(
  leadId: string,
  input: MemberInput,
): Promise<ConvertResult> {
  // permiso de rol ANTES de tocar la base (getTenantDb no mira el rol; antes también lo frenaba la RLS)
  const { tenantId } = await requirePermission("socios.editar");
  const supabase = getTenantDb(tenantId);

  const { data: leadData } = await supabase
    .from("leads")
    .select("id,contact_id,status,converted_member_id")
    .eq("id", leadId)
    .maybeSingle();
  const lead = leadData as {
    id: string;
    contact_id: string | null;
    status: string;
    converted_member_id: string | null;
  } | null;
  if (!lead) return { ok: false, error: "lead_inexistente" };

  if (!canConvertLead(lead)) {
    if (!lead.converted_member_id) return { ok: false, error: "error" };
    await advanceOnboarding(supabase, leadId, lead.converted_member_id);
    revalidatePath("/admin/incorporacion");
    return {
      ok: true,
      memberId: lead.converted_member_id,
      alreadyConverted: true,
    };
  }

  const email = input.email?.trim() || null;
  const phone = input.phone?.trim() || null;
  const display =
    input.display_name?.trim() ||
    `${input.first_name} ${input.last_name}`.trim();

  let contactId = lead.contact_id;
  if (!contactId) {
    const resolved = await resolveContactId(supabase, { email, phone, display });
    if (resolved.error || !resolved.contactId) {
      return { ok: false, error: "contacto_error" };
    }
    contactId = resolved.contactId;
  }

  const { data: existingData, error: existingError } = await supabase
    .from("members")
    .select("id,source_lead_id")
    .eq("contact_id", contactId)
    .maybeSingle();
  if (existingError) return { ok: false, error: "member_error" };
  const existing = existingData as {
    id: string;
    source_lead_id: string | null;
  } | null;
  if (existing) {
    if (existing.source_lead_id !== leadId) {
      return { ok: false, error: "ya_socio" };
    }
    // Reintento tras un update de lead fallido: reparar el lead (self-healing).
    const { error: healError } = await supabase
      .from("leads")
      .update({ status: "socio", converted_member_id: existing.id })
      .eq("id", leadId)
      .is("converted_member_id", null);
    if (healError) {
      return { ok: false, memberId: existing.id, error: "lead_update_error" };
    }
    await advanceOnboarding(supabase, leadId, existing.id);
    revalidatePath("/admin/socios");
    revalidatePath("/admin/incorporacion");
    revalidatePath("/admin");
    return { ok: true, memberId: existing.id, alreadyConverted: true };
  }

  // solo columnas de MemberInput: tenant_id/status/source_lead_id del cuerpo no llegan a la base
  const { contact: contactData, member: memberData } = splitInput(pickMemberInput(input));

  // Cupo de socios del plan: ANTES de insertar el socio (un rechazo no toca el lead).
  try {
    await assertQuota(tenantId, "members");
  } catch (e) {
    if (e instanceof QuotaError) return { ok: false, error: e.code };
    throw e;
  }

  // 1) member primero: si falla no se toca el lead.
  const { data: member, error: memberError } = await supabase
    .from("members")
    // memberData sale de pickMemberInput (columnas de MemberInput, con first_name/last_name/dni): el cast es solo de él
    .insert({
      ...(memberData as Pick<Tables["members"]["Insert"], "first_name" | "last_name" | "dni">),
      contact_id: contactId,
      origin: "lead",
      source_lead_id: leadId,
    })
    .select("id")
    .single();
  if (memberError || !member) {
    return { ok: false, error: memberErrorCode(memberError) };
  }
  const memberId = (member as { id: string }).id;

  // Sincronizar datos de contacto (best effort: el member ya existe).
  if (Object.keys(contactData).length) {
    await supabase.from("contacts").update(contactData as Tables["contacts"]["Update"]).eq("id", contactId);
  }

  // 2) lead después, verificando el error.
  const { error: leadError } = await supabase
    .from("leads")
    .update({ status: "socio", converted_member_id: memberId })
    .eq("id", leadId);
  if (leadError) return { ok: false, memberId, error: "lead_update_error" };

  await advanceOnboarding(supabase, leadId, memberId);
  revalidatePath("/admin/socios");
  revalidatePath("/admin/incorporacion");
  revalidatePath("/admin");
  return { ok: true, memberId };
}

export async function getConvertPrefill(leadId: string): Promise<{
  display_name: string | null;
  phone: string | null;
  email: string | null;
  contact_id: string | null;
  dni: string | null;
}> {
  const { tenantId } = await requirePermission("socios.editar");
  const empty = { display_name: null, phone: null, email: null, contact_id: null, dni: null };
  const { data } = await getTenantDb(tenantId)
    .from("leads")
    .select("contact_id,notes,contact:contacts(display_name,phone,email)")
    .eq("id", leadId)
    .maybeSingle();
  const row = data as unknown as {
    contact_id: string | null;
    notes: string | null;
    contact: { display_name: string | null; phone: string | null; email: string | null } | null;
  } | null;
  if (!row) return empty;
  return {
    display_name: row.contact?.display_name ?? null,
    phone: row.contact?.phone ?? null,
    email: row.contact?.email ?? null,
    contact_id: row.contact_id,
    dni: /DNI:\s*([\w.\-]+)/i.exec(row.notes ?? "")?.[1]?.replace(/\D/g, "") || null,
  };
}
