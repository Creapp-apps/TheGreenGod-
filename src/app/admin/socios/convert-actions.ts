"use server";

import { hasLegajoData, parseLegajo, type Legajo } from "@/lib/socios/legajo";
import { splitAddress } from "@/lib/socios/address-split";
import { leadDocEntries } from "@/lib/asociacion/documentos";
import { getTenantStorage } from "@/lib/tenant/storage";
import { syncLegajo } from "@/lib/socios/legajo-sync";
import { withLegajoNumero } from "@/lib/socios/legajo-numero";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { assertQuota, QuotaError } from "@/lib/usage/quotas";
import type { Database } from "@/types/database.types";
import { canConvertLead } from "@/lib/socios/rules";
import { INCORPORACION_PLAN_KEY, isPlanConfigured, parsePlan } from "@/lib/incorporacion/plan";
import { BOARD_STEPS, type OnboardingStep } from "@/lib/incorporacion/steps";
import {
  memberErrorCode,
  pickMemberInput,
  resolveContactId,
  splitInput,
} from "@/lib/socios/contacts";
import { importIntakeToAdmission } from "@/lib/turnos/import-intake";
import { importConsultationToAdmission } from "@/lib/turnos/import-consultation";
import { assignTreatingDoctor } from "@/lib/turnos/treating-doctor";
import type { MemberInput } from "./actions";
import { esNombrePendiente } from "@/lib/incorporacion/manual";

type Tables = Database["public"]["Tables"];

type ConvertResult = {
  ok: boolean;
  memberId?: string;
  error?: string;
  alreadyConverted?: boolean;
};

// Incorporación: convertir a socio cierra la tarjeta del tablero («Socio») y la vincula con el socio. Si ya hay un plan
// de incorporación cargado, el socio queda con esa cuota. Best effort: el socio ya existe, un error acá se loguea y no
// cambia el resultado. Un lead sin tarjeta (nunca se envió a incorporaciones) queda exactamente como antes.
async function advanceOnboarding(supabase: TenantDb, leadId: string, memberId: string): Promise<void> {
  try {
    const { data: row } = await supabase.from("member_onboarding").select("id,step").eq("lead_id", leadId).maybeSingle();
    const step = (row as { step: OnboardingStep } | null)?.step;
    if (!step || !BOARD_STEPS.includes(step)) return;

    const { error } = await supabase
      .from("member_onboarding")
      .update({ step: "activa", step_changed_at: new Date().toISOString(), due_at: null, member_id: memberId } as never)
      .eq("lead_id", leadId)
      .eq("step", step);
    if (error) {
      console.error("[incorporacion] advanceOnboarding: update de la tarjeta falló", error);
      return;
    }

    const { data: planRow } = await supabase.from("business_settings").select("value").eq("key", INCORPORACION_PLAN_KEY).maybeSingle();
    const plan = parsePlan((planRow as { value?: unknown } | null)?.value);
    if (!isPlanConfigured(plan)) return;
    const { error: memberError } = await supabase
      .from("members")
      .update({ fee_amount: plan.expensa_monto, fee_period: plan.expensa_periodo })
      .eq("id", memberId);
    if (memberError) console.error("[incorporacion] advanceOnboarding: update del socio falló", memberError);
  } catch (e) {
    console.error("[incorporacion] advanceOnboarding falló", e);
  }
}

/**
 * `stage "legajo"`: la persona queda como `en_legajo` (legajo en armado, todavía no es socia): no consume cupo, no cierra
 * el lead ni la tarjeta del tablero. El alta real la hace `finalizeConversion` al registrarse el canon.
 */
export async function convertLeadToMember(
  leadId: string,
  input: MemberInput,
  stage: "socio" | "legajo" = "socio",
): Promise<ConvertResult> {
  // permiso de rol ANTES de tocar la base (getTenantDb no mira el rol; antes también lo frenaba la RLS)
  const { tenantId, id: userId, full_name } = await requirePermission("socios.editar");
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
    .select("id,source_lead_id,status")
    .eq("contact_id", contactId)
    .maybeSingle();
  if (existingError) return { ok: false, error: "member_error" };
  const existing = existingData as {
    id: string;
    source_lead_id: string | null;
    status?: string;
  } | null;
  if (existing) {
    if (existing.source_lead_id !== leadId) {
      return { ok: false, error: "ya_socio" };
    }
    // Reintento de «Armar legajo»: se reabre el legajo en armado, el lead no se toca.
    if (stage === "legajo") {
      // Si el vínculo de la tarjeta había fallado, el reintento lo repara.
      await supabase.from("member_onboarding").update({ member_id: existing.id } as never).eq("lead_id", leadId);
      return { ok: true, memberId: existing.id, alreadyConverted: true };
    }
    // Con el legajo en armado el alta es con «Canon pagado» (no se la da por socia sin cobrar).
    if (existing.status === "en_legajo") return { ok: false, error: "legajo_en_curso" };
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
  const { contact: contactData, member: memberDraft } = splitInput(pickMemberInput(input, full_name));
  // N° de legajo correlativo de 4 cifras si no vino cargado.
  const memberData = await withLegajoNumero(supabase, memberDraft as { legajo?: Record<string, string | undefined> });

  // Cupo de socios del plan: ANTES de insertar el socio (un rechazo no toca el lead).
  // En legajo no cuenta como socio: el cupo se controla al finalizar la conversión.
  if (stage === "socio") {
    try {
      await assertQuota(tenantId, "members");
    } catch (e) {
      if (e instanceof QuotaError) return { ok: false, error: e.code };
      throw e;
    }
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
      ...(stage === "legajo" ? { status: "en_legajo" } : {}),
    })
    .select("id")
    .single();
  if (memberError || !member) {
    return { ok: false, error: memberErrorCode(memberError) };
  }
  const memberId = (member as { id: string }).id;
  await attachLeadConsent(supabase, tenantId, leadId, memberId, userId);
  const legajo = (memberData as { legajo?: Legajo }).legajo;
  if (legajo && hasLegajoData(legajo)) await syncLegajo(supabase, tenantId, { memberId, contactId, userId }, legajo);

  // Sincronizar datos de contacto (best effort: el member ya existe).
  if (Object.keys(contactData).length) {
    await supabase.from("contacts").update(contactData as Tables["contacts"]["Update"]).eq("id", contactId);
  }

  if (stage === "legajo") {
    // La tarjeta se queda donde está; solo se vincula con la persona para poder armar y enviar su legajo.
    const { error: linkError } = await supabase.from("member_onboarding").update({ member_id: memberId } as never).eq("lead_id", leadId);
    if (linkError) console.error("[incorporacion] armar legajo: vínculo de la tarjeta falló", linkError);
    await importIntakeToAdmission(supabase, tenantId, memberId, contactId, userId);
    await importConsultationToAdmission(supabase, tenantId, memberId, contactId, userId);
    await assignTreatingDoctor(supabase, memberId, contactId);
    revalidatePath("/admin/incorporacion");
    return { ok: true, memberId };
  }

  // 2) lead después, verificando el error.
  const { error: leadError } = await supabase
    .from("leads")
    .update({ status: "socio", converted_member_id: memberId })
    .eq("id", leadId);
  if (leadError) return { ok: false, memberId, error: "lead_update_error" };

  await advanceOnboarding(supabase, leadId, memberId);
  // La historia clínica que completó al reservar su turno pasa a la admisión clínica (best effort: el socio ya existe).
  await importIntakeToAdmission(supabase, tenantId, memberId, contactId, userId);
  await importConsultationToAdmission(supabase, tenantId, memberId, contactId, userId);
  await assignTreatingDoctor(supabase, memberId, contactId);
  revalidatePath("/admin/socios");
  revalidatePath("/admin/incorporacion");
  revalidatePath("/admin");
  return { ok: true, memberId };
}

/**
 * Segunda mitad de la conversión: el canon está pago. La persona pasa de `en_legajo` a `activo`, el lead a `socio` y la
 * tarjeta a «Socio» (con la cuota del plan). Idempotente.
 */
export async function finalizeConversion(leadId: string, memberId: string): Promise<{ ok: boolean; error?: string }> {
  const { tenantId } = await requirePermission("socios.editar");
  const supabase = getTenantDb(tenantId);
  try {
    await assertQuota(tenantId, "members");
  } catch (e) {
    if (e instanceof QuotaError) return { ok: false, error: e.code };
    throw e;
  }
  const { error: memberError } = await supabase.from("members").update({ status: "activo" }).eq("id", memberId);
  if (memberError) return { ok: false, error: "member_error" };
  const { error: leadError } = await supabase.from("leads").update({ status: "socio", converted_member_id: memberId }).eq("id", leadId);
  if (leadError) return { ok: false, error: "lead_update_error" };
  await advanceOnboarding(supabase, leadId, memberId);
  revalidatePath("/admin/socios");
  revalidatePath("/admin/incorporacion");
  revalidatePath("/admin");
  return { ok: true };
}

export async function getConvertPrefill(leadId: string): Promise<{
  display_name: string | null;
  phone: string | null;
  email: string | null;
  contact_id: string | null;
  dni: string | null;
  /** Lo que la persona cargó en su solicitud (web o firma por enlace): llega precargado al alta. */
  birth_date: string | null;
  address: string | null;
  province: string | null;
  legajo: Legajo;
  /** Documentos que la persona (o el equipo) ya cargó en la solicitud: el legajo los toma de ahí. */
  docs: { kind: string; leadKind: string; name: string; mime: string }[];
}> {
  const { tenantId } = await requirePermission("socios.editar");
  const empty = { display_name: null, phone: null, email: null, contact_id: null, dni: null, birth_date: null, address: null, province: null, legajo: {} as Legajo, docs: [] };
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
  // Datos de la solicitud (mejor esfuerzo: las columnas nuevas pueden no existir todavía).
  const reqRes = await Promise.resolve(getTenantDb(tenantId).from("leads").select("dni,domicilio,localidad,provincia,medico_tratante,medico_matricula,diagnostico,fecha_nacimiento").eq("id", leadId).maybeSingle()).catch(() => null);
  const req = reqRes?.data as { dni?: string | null; domicilio?: string | null; localidad?: string | null; provincia?: string | null; medico_tratante?: string | null; medico_matricula?: string | null; diagnostico?: string | null; fecha_nacimiento?: string | null } | null;
  const base = await Promise.resolve(getTenantDb(tenantId).from("leads").select("dni,domicilio,localidad,provincia,medico_tratante,medico_matricula,diagnostico").eq("id", leadId).maybeSingle()).catch(() => null);
  const r = (req ?? (base?.data as typeof req)) ?? null;
  // El domicilio de la solicitud es un solo texto: se parte en calle / número (y piso / depto) para precargar el legajo.
  const legajo = parseLegajo({ localidad: r?.localidad, medico: r?.medico_tratante, matricula: r?.medico_matricula, diagnostico: r?.diagnostico, ...splitAddress(r?.domicilio) });
  return {
    birth_date: r?.fecha_nacimiento ?? null,
    address: r?.domicilio ?? null,
    province: r?.provincia ?? null,
    legajo,
    docs: await leadDocsForForm(tenantId, leadId),
    display_name: esNombrePendiente(row.contact?.display_name) ? null : (row.contact?.display_name ?? null),
    phone: row.contact?.phone ?? null,
    email: row.contact?.email ?? null,
    contact_id: row.contact_id,
    dni: r?.dni?.replace(/\D/g, "") || /DNI:\s*([\w.\-]+)/i.exec(row.notes ?? "")?.[1]?.replace(/\D/g, "") || null,
  };
}

async function leadDocsForForm(tenantId: string, leadId: string) {
  const db = getTenantDb(tenantId);
  try {
    let lead = (await db.from("leads").select("consentimiento_doc,documentos").eq("id", leadId).maybeSingle()).data as { consentimiento_doc?: unknown; documentos?: unknown } | null;
    if (!lead) lead = (await db.from("leads").select("consentimiento_doc").eq("id", leadId).maybeSingle()).data as { consentimiento_doc?: unknown } | null;
    return leadDocEntries(lead).map((d) => {
      const ext = d.file.split(".").pop() ?? "pdf";
      const mime = ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
      return { kind: d.legajoKind, leadKind: d.kind, name: d.name, mime };
    });
  } catch {
    return [];
  }
}

/**
 * Los documentos que subió la persona (consentimiento, DNI y credencial) pasan a los documentos del legajo del socio.
 * Se referencia el mismo archivo (no se copia). Mejor esfuerzo: nunca cambia el resultado de la conversión.
 */
async function attachLeadConsent(db: TenantDb, tenantId: string, leadId: string, memberId: string, userId: string): Promise<void> {
  try {
    // `documentos` (migración 0089) puede no existir todavía: si falla esa lectura se pasa al menos el consentimiento.
    let lead = (await db.from("leads").select("consentimiento_doc,documentos").eq("id", leadId).maybeSingle()).data as { consentimiento_doc?: unknown; documentos?: unknown } | null;
    if (!lead) lead = (await db.from("leads").select("consentimiento_doc").eq("id", leadId).maybeSingle()).data as { consentimiento_doc?: unknown } | null;
    // Constancia del paso «actualizá el lugar de cultivo en tu REPROCANN» (viaja en leads.documentos): pasa al legajo.
    const cv = (lead?.documentos as { cultivo_confirmado?: unknown } | null | undefined)?.cultivo_confirmado;
    if (typeof cv === "string" && !Number.isNaN(Date.parse(cv))) {
      const { data: m } = await db.from("members").select("legajo").eq("id", memberId).maybeSingle();
      const cur = (m as unknown as { legajo?: Record<string, unknown> } | null)?.legajo ?? {};
      if (!cur.cultivo_confirmado) await db.from("members").update({ legajo: { ...cur, cultivo_confirmado: cv } } as never).eq("id", memberId);
    }
    const docs = leadDocEntries(lead);
    if (!docs.length) return;
    const { data: cur } = await db.from("members").select("files").eq("id", memberId).maybeSingle();
    const files = Array.isArray((cur as unknown as { files?: unknown } | null)?.files) ? ((cur as unknown as { files: { path?: unknown }[] }).files) : [];
    const added: unknown[] = [];
    for (const d of docs) {
      const path = `${tenantId}/${d.dir}/${d.file}`;
      if (files.some((f) => f.path === path)) continue; // reintento: el mismo archivo no se duplica
      const info = await getTenantStorage(tenantId).stat("org-documents", path).catch(() => null);
      if (!info) continue;
      const ext = d.file.split(".").pop() ?? "pdf";
      const mime = ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
      added.push({ id: crypto.randomUUID(), name: d.name, path, mime, size: info.size, by: userId, at: new Date().toISOString(), kind: d.legajoKind });
    }
    if (added.length) await db.from("members").update({ files: [...files, ...added] } as never).eq("id", memberId);
  } catch {
    /* sin detalle */
  }
}
