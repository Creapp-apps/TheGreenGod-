"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase/server";
import { canConvertLead, normalizeDni } from "@/lib/socios/rules";
import type { MemberInput } from "./actions";

const PG_UNIQUE_VIOLATION = "23505";
const CONTACT_KEYS = ["display_name", "phone", "email"] as const;
const quote = (v: string) => `"${v.replace(/(["\\])/g, "\\$1")}"`;

type PgError = { code?: string; message?: string; details?: string } | null;

// Mismo mapeo que actions.ts (no exportable desde un archivo "use server").
function memberErrorCode(e: PgError): string {
  if (e?.code !== PG_UNIQUE_VIOLATION) return "error";
  const text = `${e.message ?? ""} ${e.details ?? ""}`;
  if (text.includes("members_dni_uidx") || /\(dni\)/.test(text)) {
    return "dni_duplicado";
  }
  if (text.includes("contact_id")) return "ya_socio";
  return "error";
}

type ConvertResult = {
  ok: boolean;
  memberId?: string;
  error?: string;
  alreadyConverted?: boolean;
};

export async function convertLeadToMember(
  leadId: string,
  input: MemberInput,
): Promise<ConvertResult> {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "no_autorizado" };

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
    return {
      ok: true,
      memberId: lead.converted_member_id as string,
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
    const conds: string[] = [];
    if (email) conds.push(`email.eq.${quote(email)}`);
    if (phone) conds.push(`phone.eq.${quote(phone)}`);
    if (conds.length) {
      const { data, error } = await supabase
        .from("contacts")
        .select("id")
        .or(conds.join(","))
        .limit(1);
      if (error) return { ok: false, error: "contacto_error" };
      contactId = (data as { id: string }[] | null)?.[0]?.id ?? null;
    }
    if (!contactId) {
      const { data, error } = await supabase
        .from("contacts")
        .insert({ display_name: display, phone, email })
        .select("id")
        .single();
      if (error || !data) return { ok: false, error: "contacto_error" };
      contactId = (data as { id: string }).id;
    }
  }

  const { data: existing } = await supabase
    .from("members")
    .select("id")
    .eq("contact_id", contactId)
    .maybeSingle();
  if (existing) return { ok: false, error: "ya_socio" };

  // Campos de contacto van al contact (no a members); el resto al member.
  const memberData: Record<string, unknown> = {};
  const contactData: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined) continue;
    if ((CONTACT_KEYS as readonly string[]).includes(k)) {
      if (typeof v === "string" && v.trim() === "") continue;
      contactData[k] = typeof v === "string" ? v.trim() : v;
    } else memberData[k] = k === "dni" ? normalizeDni(String(v)) : v;
  }

  // 1) member primero: si falla no se toca el lead.
  const { data: member, error: memberError } = await supabase
    .from("members")
    .insert({
      ...memberData,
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
    await supabase.from("contacts").update(contactData).eq("id", contactId);
  }

  // 2) lead después, verificando el error.
  const { error: leadError } = await supabase
    .from("leads")
    .update({ status: "socio", converted_member_id: memberId })
    .eq("id", leadId);
  if (leadError) return { ok: false, memberId, error: "lead_update_error" };

  revalidatePath("/admin/socios");
  revalidatePath("/admin");
  return { ok: true, memberId };
}

export async function getConvertPrefill(leadId: string): Promise<{
  display_name: string | null;
  phone: string | null;
  email: string | null;
  contact_id: string | null;
}> {
  const empty = { display_name: null, phone: null, email: null, contact_id: null };
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return empty;
  const { data } = await supabase
    .from("leads")
    .select("contact_id,contact:contacts(display_name,phone,email)")
    .eq("id", leadId)
    .maybeSingle();
  const row = data as unknown as {
    contact_id: string | null;
    contact: { display_name: string | null; phone: string | null; email: string | null } | null;
  } | null;
  if (!row) return empty;
  return {
    display_name: row.contact?.display_name ?? null,
    phone: row.contact?.phone ?? null,
    email: row.contact?.email ?? null,
    contact_id: row.contact_id,
  };
}
