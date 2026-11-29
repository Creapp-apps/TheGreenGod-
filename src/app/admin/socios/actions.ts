"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase/server";
import { normalizeDni } from "@/lib/socios/rules";
import type { FeePeriod, MemberOrigin, MemberStatus } from "@/lib/socios/types";

export type MemberInput = {
  first_name: string;
  last_name: string;
  dni: string;
  birth_date?: string | null;
  address?: string | null;
  province?: string | null;
  phone?: string | null;
  email?: string | null;
  display_name?: string | null;
  fee_amount?: number | null;
  fee_period?: FeePeriod | null;
  next_due_date?: string | null;
  cultivation_active?: boolean;
  notes?: string | null;
};

export type MemberRow = {
  id: string;
  contact_id: string;
  first_name: string;
  last_name: string;
  dni: string;
  status: MemberStatus;
  joined_at: string;
  next_due_date: string | null;
  cultivation_active: boolean;
  display_name: string | null;
  phone: string | null;
  email: string | null;
};

export type MemberDetail = {
  id: string;
  contact_id: string;
  first_name: string;
  last_name: string;
  dni: string;
  birth_date: string | null;
  address: string | null;
  province: string | null;
  status: MemberStatus;
  joined_at: string;
  origin: MemberOrigin;
  source_lead_id: string | null;
  fee_amount: number | null;
  fee_period: FeePeriod | null;
  next_due_date: string | null;
  last_payment_at: string | null;
  cultivation_active: boolean;
  notes: string | null;
  contact: {
    id: string;
    display_name: string | null;
    phone: string | null;
    email: string | null;
  } | null;
  /** Puntero al lead de origen (si el socio vino de una conversión). */
  lead: { id: string } | null;
};

const CONTACT_KEYS = ["display_name", "phone", "email"] as const;
const PG_UNIQUE_VIOLATION = "23505";

async function getUser() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

type PgError = { code?: string; message?: string; details?: string } | null;

/** Mapea un error de insert/update de members a un código de dominio. */
function memberErrorCode(e: PgError): string {
  if (e?.code !== PG_UNIQUE_VIOLATION) return "error";
  const text = `${e.message ?? ""} ${e.details ?? ""}`;
  if (text.includes("members_dni_uidx") || /\(dni\)/.test(text)) {
    return "dni_duplicado";
  }
  if (text.includes("contact_id")) return "ya_socio";
  return "error";
}
const quote = (v: string) => `"${v.replace(/(["\\])/g, "\\$1")}"`;

function splitInput(input: Partial<MemberInput>) {
  const contact: Record<string, unknown> = {};
  const member: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined) continue;
    if ((CONTACT_KEYS as readonly string[]).includes(k)) {
      // vacío/whitespace = sin cambio: no pisar el contacto (rompe el matcheo del inbox)
      if (typeof v === "string" && v.trim() === "") continue;
      contact[k] = typeof v === "string" ? v.trim() : v;
    }
    else member[k] = k === "dni" ? normalizeDni(String(v)) : v;
  }
  return { contact, member };
}

export async function createMember(
  input: MemberInput,
): Promise<{ ok: boolean; memberId?: string; error?: string }> {
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };

  const { contact: contactData, member: memberData } = splitInput(input);
  const email = input.email?.trim() || null;
  const phone = input.phone?.trim() || null;

  let contactId: string | null = null;
  const conds: string[] = [];
  if (email) conds.push(`email.eq.${quote(email)}`);
  if (phone) conds.push(`phone.eq.${quote(phone)}`);
  if (conds.length) {
    const { data, error: lookupError } = await supabase
      .from("contacts")
      .select("id")
      .or(conds.join(","))
      .limit(1);
    if (lookupError) return { ok: false, error: "contacto_error" };
    contactId = (data as { id: string }[] | null)?.[0]?.id ?? null;
  }

  if (contactId) {
    const { data: existing } = await supabase
      .from("members")
      .select("id")
      .eq("contact_id", contactId)
      .maybeSingle();
    if (existing) return { ok: false, error: "ya_socio" };
  } else {
    const display =
      input.display_name?.trim() ||
      `${input.first_name} ${input.last_name}`.trim();
    const { data, error } = await supabase
      .from("contacts")
      .insert({ ...contactData, display_name: display, phone, email })
      .select("id")
      .single();
    if (error || !data) return { ok: false, error: "contacto_error" };
    contactId = (data as { id: string }).id;
  }

  const { data, error } = await supabase
    .from("members")
    .insert({ ...memberData, contact_id: contactId, origin: "directa" })
    .select("id")
    .single();
  if (error) {
    return { ok: false, error: memberErrorCode(error) };
  }
  revalidatePath("/admin/socios");
  return { ok: true, memberId: (data as { id: string }).id };
}

export async function updateMember(
  memberId: string,
  input: Partial<MemberInput>,
): Promise<{ ok: boolean; error?: string }> {
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };

  const { contact, member } = splitInput(input);

  if (Object.keys(member).length) {
    const { error } = await supabase
      .from("members")
      .update(member)
      .eq("id", memberId);
    if (error) {
      return { ok: false, error: memberErrorCode(error) };
    }
  }

  if (Object.keys(contact).length) {
    const { data: m } = await supabase
      .from("members")
      .select("contact_id")
      .eq("id", memberId)
      .maybeSingle();
    const contactId = (m as { contact_id: string } | null)?.contact_id;
    if (!contactId) return { ok: false, error: "no_encontrado" };
    const { error } = await supabase
      .from("contacts")
      .update(contact)
      .eq("id", contactId);
    if (error) return { ok: false, error: "contacto_error" };
  }

  revalidatePath("/admin/socios");
  revalidatePath(`/admin/socios/${memberId}`);
  return { ok: true };
}

export async function setMemberStatus(
  memberId: string,
  status: MemberStatus,
): Promise<void> {
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase.from("members").update({ status }).eq("id", memberId);
  revalidatePath("/admin/socios");
  revalidatePath(`/admin/socios/${memberId}`);
}

type RawRow = Omit<MemberRow, "display_name" | "phone" | "email"> & {
  contact: { display_name: string | null; phone: string | null; email: string | null } | null;
};

export async function listMembers(filter?: {
  status?: MemberStatus;
  q?: string;
}): Promise<MemberRow[]> {
  const { supabase, user } = await getUser();
  if (!user) return [];
  let query = supabase
    .from("members")
    .select(
      "id,contact_id,first_name,last_name,dni,status,joined_at,next_due_date,cultivation_active,contact:contacts(display_name,phone,email)",
    )
    .order("last_name", { ascending: true });
  if (filter?.status) query = query.eq("status", filter.status);
  const { data } = await query;

  const rows = ((data ?? []) as unknown as RawRow[]).map(
    ({ contact, ...m }): MemberRow => ({
      ...m,
      display_name: contact?.display_name ?? null,
      phone: contact?.phone ?? null,
      email: contact?.email ?? null,
    }),
  );

  const q = filter?.q?.trim().toLowerCase();
  if (!q) return rows;
  const qDni = normalizeDni(q);
  return rows.filter((r) =>
    [r.first_name, r.last_name, r.display_name, r.email].some((v) =>
      v?.toLowerCase().includes(q),
    ) || (qDni !== "" && r.dni.includes(qDni)),
  );
}

export async function getMember(
  memberId: string,
): Promise<MemberDetail | null> {
  const { supabase, user } = await getUser();
  if (!user) return null;
  const { data } = await supabase
    .from("members")
    .select("*,contact:contacts(id,display_name,phone,email)")
    .eq("id", memberId)
    .maybeSingle();
  if (!data) return null;
  const m = data as unknown as Omit<MemberDetail, "lead">;
  return { ...m, lead: m.source_lead_id ? { id: m.source_lead_id } : null };
}
