"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAnyPermission, requirePermission } from "@/lib/auth/roles";
import { scopeDoctorId } from "@/lib/auth/scope";
import { patientContactIds } from "@/lib/auth/patients";
import { normalizeDni } from "@/lib/socios/rules";
import {
  memberErrorCode,
  resolveContactId,
  splitInput,
} from "@/lib/socios/contacts";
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
  fee_amount: number | null;
  fee_period: FeePeriod | null;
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

async function getUser() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

export async function createMember(
  input: MemberInput,
): Promise<{ ok: boolean; memberId?: string; error?: string }> {
  await requirePermission("socios.editar");
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };

  const { contact: contactData, member: memberData } = splitInput(input);
  const email = input.email?.trim() || null;
  const phone = input.phone?.trim() || null;

  const display =
    input.display_name?.trim() ||
    `${input.first_name} ${input.last_name}`.trim();
  const resolved = await resolveContactId(supabase, {
    email,
    phone,
    display,
    extra: contactData,
  });
  if (resolved.error || !resolved.contactId) {
    return { ok: false, error: "contacto_error" };
  }
  const contactId = resolved.contactId;
  if (resolved.found) {
    const { data: existing } = await supabase
      .from("members")
      .select("id")
      .eq("contact_id", contactId)
      .maybeSingle();
    if (existing) return { ok: false, error: "ya_socio" };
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
  await requirePermission("socios.editar");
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
  await requirePermission("socios.editar");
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
  // Médico: solo sus pacientes. Tesorería: lectura de todos.
  const scope = scopeDoctorId(await requireAnyPermission("socios.todos", "socios.propios"), "socios");
  if (scope === null) return [];
  const { supabase, user } = await getUser();
  if (!user) return [];
  let ownContacts: string[] | null = null;
  if (scope !== "all") {
    ownContacts = [...(await patientContactIds(supabase as never, scope))];
    if (ownContacts.length === 0) return [];
  }
  let query = supabase
    .from("members")
    .select(
      "id,contact_id,first_name,last_name,dni,status,joined_at,next_due_date,fee_amount,fee_period,cultivation_active,contact:contacts(display_name,phone,email)",
    )
    .order("last_name", { ascending: true });
  if (filter?.status) query = query.eq("status", filter.status);
  if (ownContacts) query = query.in("contact_id", ownContacts);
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
  const scope = scopeDoctorId(await requireAnyPermission("socios.todos", "socios.propios"), "socios");
  if (scope === null) return null;
  const { supabase, user } = await getUser();
  if (!user) return null;
  const { data } = await supabase
    .from("members")
    .select("*,contact:contacts(id,display_name,phone,email)")
    .eq("id", memberId)
    .maybeSingle();
  if (!data) return null;
  const m = data as unknown as Omit<MemberDetail, "lead">;
  if (scope !== "all" && !(await patientContactIds(supabase as never, scope)).has((data as { contact_id: string }).contact_id)) {
    return null;
  }
  return { ...m, lead: m.source_lead_id ? { id: m.source_lead_id } : null };
}

/**
 * Elimina un socio. Solo admin. Si tiene dispensas, pagos de cuota o movimientos,
 * no se borra (hay que marcarlo inactivo para conservar el historial).
 */
export async function deleteMember(
  memberId: string,
): Promise<{ ok: boolean; error?: string }> {
  await requirePermission("eliminar");
  const admin = createAdminClient();
  const count = async (table: string) => {
    const { count: n } = await admin
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("member_id", memberId);
    return n ?? 0;
  };
  const [disp, pays, movs] = await Promise.all([
    count("dispensations"),
    count("member_payments"),
    count("finance_movements"),
  ]);
  if (disp + pays + movs > 0) return { ok: false, error: "con_historial" };
  const { data, error } = await admin
    .from("members")
    .delete()
    .eq("id", memberId)
    .select("id");
  if (error || !data?.length) return { ok: false, error: "error" };
  revalidatePath("/admin/socios");
  return { ok: true };
}
