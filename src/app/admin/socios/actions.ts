"use server";

import { MEMBER_STATUSES_VISIBLE } from "@/lib/socios/types";
import { revalidatePath } from "next/cache";
import { getTenantDb } from "@/lib/tenant/db";
import { assertQuota, QuotaError } from "@/lib/usage/quotas";
import { requireAnyPermission, requirePermission } from "@/lib/auth/roles";
import { scopeDoctorId } from "@/lib/auth/scope";
import { patientContactIds } from "@/lib/auth/patients";
import { normalizeDni } from "@/lib/socios/rules";
import { lastOrderByMember } from "@/lib/socios/last-order";
import {
  memberErrorCode,
  pickMemberInput,
  resolveContactId,
  splitInput,
} from "@/lib/socios/contacts";
import { parseLegajo, hasLegajoData, type Legajo } from "@/lib/socios/legajo";
import { syncLegajo } from "@/lib/socios/legajo-sync";
import { withLegajoNumero } from "@/lib/socios/legajo-numero";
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
  /** Fecha de alta (vacío = hoy). */
  joined_at?: string | null;
  /** Ficha de alta ampliada (migración 0080). */
  legajo?: Legajo;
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
  /** Fecha de su último pedido (la «última dispensa»); null si nunca pidió. */
  last_order_at: string | null;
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
  legajo: Legajo;
  /** Médico tratante (por defecto, el que lo atendió). */
  treating_doctor_id?: string | null;
  contact: {
    id: string;
    display_name: string | null;
    phone: string | null;
    email: string | null;
  } | null;
  /** Puntero al lead de origen (si el socio vino de una conversión). */
  lead: { id: string } | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = { ok: false, error: "no_encontrado" } as const;

export async function createMember(
  input: MemberInput,
): Promise<{ ok: boolean; memberId?: string; error?: string }> {
  const { tenantId, id: userId, full_name } = await requirePermission("socios.editar");
  const supabase = getTenantDb(tenantId);
  input = pickMemberInput(input, full_name) as MemberInput;

  const { contact: contactData, member: memberDraft } = splitInput(input);
  const memberData = await withLegajoNumero(supabase, memberDraft as { legajo?: Record<string, string | undefined> });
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

  // Cupo de socios del plan: ANTES de insertar.
  try {
    await assertQuota(tenantId, "members");
  } catch (e) {
    if (e instanceof QuotaError) return { ok: false, error: e.code };
    throw e;
  }

  const { data, error } = await supabase
    .from("members")
    .insert({ ...memberData, contact_id: contactId, origin: "directa" } as never)
    .select("id")
    .single();
  if (error) {
    return { ok: false, error: memberErrorCode(error) };
  }
  const memberId = (data as { id: string }).id;
  if (input.legajo && hasLegajoData(input.legajo)) await syncLegajo(supabase, tenantId, { memberId, contactId, userId }, input.legajo);
  revalidatePath("/admin/socios");
  return { ok: true, memberId };
}

export async function updateMember(
  memberId: string,
  input: Partial<MemberInput>,
): Promise<{ ok: boolean; error?: string }> {
  const { tenantId, id: userId, full_name } = await requirePermission("socios.editar");
  if (!UUID.test(memberId)) return NOT_FOUND;
  const supabase = getTenantDb(tenantId);

  // El socio tiene que ser de la ONG de la sesión ANTES de escribir nada (socio ni contacto).
  const { data: own } = await supabase.from("members").select("id,contact_id").eq("id", memberId).maybeSingle();
  if (!own) return NOT_FOUND;

  const picked = pickMemberInput(input, full_name);
  const { contact, member } = splitInput(picked);

  if (Object.keys(member).length) {
    const { error } = await supabase.from("members").update(member as never).eq("id", memberId);
    if (error) {
      return { ok: false, error: memberErrorCode(error) };
    }
  }

  if (Object.keys(contact).length) {
    const { error } = await supabase.from("contacts").update(contact as never).eq("id", own.contact_id);
    if (error) return { ok: false, error: "contacto_error" };
  }

  if (picked.legajo && hasLegajoData(picked.legajo)) await syncLegajo(supabase, tenantId, { memberId, contactId: own.contact_id, userId }, picked.legajo);
  revalidatePath("/admin/socios");
  revalidatePath(`/admin/socios/${memberId}`);
  return { ok: true };
}

export async function setMemberStatus(
  memberId: string,
  status: MemberStatus,
): Promise<"cupo_socios" | null> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(memberId) || (status !== "activo" && status !== "inactivo")) return null;
  const db = getTenantDb(tenantId);
  const { data: cur } = await db.from("members").select("status").eq("id", memberId).maybeSingle();
  // Quien tiene el legajo en armado todavía no es socio: se da de alta con «Canon pagado» en Incorporación, no a mano.
  if (cur && (cur as { status: string }).status === "en_legajo") return null;
  if (status === "activo") {
    // Reactivar un socio inactivo suma al cupo de socios: sin lugar, no cambia (la ficha lo muestra por el estado).
    if (cur && (cur as { status: string }).status !== "activo") {
      try {
        await assertQuota(tenantId, "members");
      } catch (e) {
        if (e instanceof QuotaError) return "cupo_socios";
        throw e;
      }
    }
  }
  await db.from("members").update({ status }).eq("id", memberId);
  revalidatePath("/admin/socios");
  revalidatePath(`/admin/socios/${memberId}`);
  return null;
}

type RawRow = Omit<MemberRow, "display_name" | "phone" | "email" | "last_order_at"> & {
  contact: { display_name: string | null; phone: string | null; email: string | null } | null;
};

export async function listMembers(filter?: {
  status?: MemberStatus;
  q?: string;
  /** Socios o pacientes (migración 0094). Sin indicar: todos. */
  tipo?: "socio" | "paciente";
}): Promise<MemberRow[]> {
  // Médico: solo sus pacientes. Tesorería: lectura de todos.
  const profile = await requireAnyPermission("socios.todos", "socios.propios");
  const scope = scopeDoctorId(profile, "socios");
  if (scope === null) return [];
  const supabase = getTenantDb(profile.tenantId);
  let ownContacts: string[] | null = null;
  if (scope !== "all") {
    ownContacts = [...(await patientContactIds(supabase, scope))];
    if (ownContacts.length === 0) return [];
  }
  const build = (conTipo: boolean) => {
    let query = supabase
      .from("members")
      .select(
        "id,contact_id,first_name,last_name,dni,status,joined_at,next_due_date,fee_amount,fee_period,cultivation_active,contact:contacts(display_name,phone,email)",
      )
      .order("last_name", { ascending: true });
    query = query.in("status", [...MEMBER_STATUSES_VISIBLE]);
    if (filter?.status) query = query.eq("status", filter.status);
    if (ownContacts) query = query.in("contact_id", ownContacts);
    if (conTipo && filter?.tipo) query = filter.tipo === "paciente" ? query.eq("member_type", "paciente") : query.neq("member_type", "paciente");
    return query;
  };
  const first = await build(true);
  let data = first.data;
  // Sin la columna member_type (migración 0094 sin aplicar): todos son socios y no hay pacientes.
  if (first.error && filter?.tipo) {
    if (filter.tipo === "paciente") return [];
    data = (await build(false)).data;
  }

  const raw = (data ?? []) as unknown as RawRow[];
  // Última dispensa: si esta lectura falla, la lista sale igual, solo sin la fecha.
  const orders = raw.length
    ? await Promise.resolve(supabase.from("patient_orders").select("member_id,submitted_at,status").in("member_id", raw.map((m) => m.id)).not("submitted_at", "is", null)).then((r) => r.data ?? []).catch(() => [])
    : [];
  const lastOrder = lastOrderByMember(orders as { member_id: string | null; submitted_at: string | null; status: string }[]);
  const rows = raw.map(
    ({ contact, ...m }): MemberRow => ({
      ...m,
      last_order_at: lastOrder.get(m.id) ?? null,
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
  const profile = await requireAnyPermission("socios.todos", "socios.propios");
  const scope = scopeDoctorId(profile, "socios");
  if (scope === null) return null;
  if (!UUID.test(memberId)) return null;
  const supabase = getTenantDb(profile.tenantId);
  const { data } = await supabase
    .from("members")
    .select("*,contact:contacts(id,display_name,phone,email)")
    .eq("id", memberId)
    .maybeSingle();
  if (!data) return null;
  const m = data as unknown as Omit<MemberDetail, "lead">;
  if (scope !== "all" && !(await patientContactIds(supabase, scope)).has((data as { contact_id: string }).contact_id)) {
    return null;
  }
  return { ...m, legajo: parseLegajo((data as { legajo?: unknown }).legajo), lead: m.source_lead_id ? { id: m.source_lead_id } : null };
}

/**
 * Elimina un socio. Solo admin. Si tiene dispensas, pagos de cuota o movimientos,
 * no se borra (hay que marcarlo inactivo para conservar el historial).
 */
export async function deleteMember(
  memberId: string,
): Promise<{ ok: boolean; error?: string }> {
  const { tenantId } = await requirePermission("eliminar");
  if (!UUID.test(memberId)) return NOT_FOUND;
  const db = getTenantDb(tenantId);
  // Un socio de otra ONG no existe para esta sesión: ni se cuentan sus movimientos ni se borra.
  const { data: own } = await db.from("members").select("id").eq("id", memberId).maybeSingle();
  if (!own) return NOT_FOUND;
  const count = async (table: "dispensations" | "member_payments" | "finance_movements") => {
    const { count: n } = await db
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
  const { data, error } = await db
    .from("members")
    .delete()
    .eq("id", memberId)
    .select("id");
  if (error || !data?.length) return { ok: false, error: "error" };
  revalidatePath("/admin/socios");
  return { ok: true };
}
