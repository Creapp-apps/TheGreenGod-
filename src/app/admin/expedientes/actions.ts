"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase/server";
import { requireAnyPermission, requirePermission } from "@/lib/auth/roles";
import { allowsDoctor, scopeDoctorId } from "@/lib/auth/scope";
import { resolveContactId } from "@/lib/socios/contacts";
import { getClubTz } from "@/lib/time/zone";
import { isSafeHttpUrl } from "@/lib/turnos/url";
import { nextCaseStatus } from "@/lib/expedientes/status";
import {
  computeExpiry,
  renewalReminderDates,
  todayInTz,
} from "@/lib/expedientes/dates";
import { caseEventMessage } from "@/lib/expedientes/messages";
import type {
  CaseEvent,
  CaseEventRow,
  CaseStatus,
  ReprocannCase,
} from "@/lib/expedientes/types";

const PG_UNIQUE_VIOLATION = "23505";
const RENEWAL_MESSAGE = "Se acerca la renovación de tu REPROCANN.";

export type CaseRow = {
  id: string;
  contact_id: string;
  member_id: string | null;
  doctor_id: string | null;
  status: CaseStatus;
  approved_at: string | null;
  expires_at: string | null;
  created_at: string;
  display_name: string | null;
  phone: string | null;
  email: string | null;
};

export type CaseDetail = ReprocannCase & {
  contact: {
    id: string;
    display_name: string | null;
    phone: string | null;
    email: string | null;
  } | null;
  member: { id: string; first_name: string; last_name: string } | null;
  doctor: { id: string; full_name: string | null } | null;
  appointment: { id: string; starts_at: string | null } | null;
  events: CaseEventRow[];
};

export type PendingEventRow = CaseEventRow & {
  case: { id: string; status: CaseStatus; contact: { display_name: string | null } | null } | null;
};

async function getUser() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

const blank = (v: string | null | undefined) =>
  v === undefined ? undefined : v === null || v.trim() === "" ? null : v.trim();

function reminderEvents(expiresAt: string) {
  return renewalReminderDates(expiresAt).map((d) => ({
    type: "recordatorio_renovacion",
    scheduled_for: d,
    message: RENEWAL_MESSAGE,
  }));
}

export async function createCase(input: {
  contact: {
    contactId?: string;
    email?: string | null;
    phone?: string | null;
    display_name?: string | null;
  };
  memberId?: string | null;
  doctorId?: string | null;
  appointmentId?: string | null;
  notes?: string | null;
}): Promise<{ ok: boolean; caseId?: string; error?: string }> {
  await requirePermission("expedientes.todos");
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };

  let contactId = input.contact.contactId;
  if (!contactId) {
    const resolved = await resolveContactId(supabase, {
      email: input.contact.email?.trim() || null,
      phone: input.contact.phone?.trim() || null,
      display: input.contact.display_name?.trim() || "Sin nombre",
    });
    if (resolved.error || !resolved.contactId) {
      return { ok: false, error: "contacto_error" };
    }
    contactId = resolved.contactId;
  }

  const { data, error } = await supabase.rpc("create_case", {
    p_case: {
      contact_id: contactId,
      member_id: input.memberId ?? null,
      doctor_id: input.doctorId ?? null,
      appointment_id: input.appointmentId ?? null,
      notes: blank(input.notes) ?? null,
      created_by: user.id,
    },
    p_event: { message: caseEventMessage("nuevo") },
  });
  if (error || !data) {
    return {
      ok: false,
      error: error?.code === PG_UNIQUE_VIOLATION ? "expediente_activo" : "error",
    };
  }
  const caseId = data as string;

  revalidatePath("/admin/expedientes");
  return { ok: true, caseId };
}

/** Alcance sobre Expedientes: "all" (gestión), la ficha del médico (solo los suyos) o null. */
async function casesScope() {
  const profile = await requireAnyPermission("expedientes.todos", "expedientes.propios");
  return scopeDoctorId(profile, "expedientes");
}

export async function advanceCaseStatus(
  caseId: string,
  event: CaseEvent,
): Promise<{ ok: boolean; error?: string }> {
  const scope = await casesScope();
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };

  const { data, error: selErr } = await supabase
    .from("reprocann_cases")
    .select("status,approved_at,doctor_id")
    .eq("id", caseId)
    .maybeSingle();
  if (selErr) return { ok: false, error: "error" };
  const row = data as { status: CaseStatus; approved_at: string | null; doctor_id: string | null } | null;
  if (!row) return { ok: false, error: "no_encontrado" };
  if (!allowsDoctor(scope, row.doctor_id ?? "")) return { ok: false, error: "no_autorizado" };

  let next: CaseStatus;
  try {
    next = nextCaseStatus(row.status, event);
  } catch {
    return { ok: false, error: "transicion_invalida" };
  }

  const events: Record<string, unknown>[] = [
    {
      type: "cambio_estado",
      from_status: row.status,
      to_status: next,
      message: caseEventMessage(next),
    },
  ];
  let approvedAt: string | null = null;
  let expiresAt: string | null = null;
  if (next === "aprobado") {
    approvedAt = row.approved_at ?? todayInTz(new Date(), await getClubTz());
    expiresAt = computeExpiry(approvedAt);
    for (const d of renewalReminderDates(expiresAt)) {
      events.push({
        type: "recordatorio_renovacion",
        scheduled_for: d,
        message: RENEWAL_MESSAGE,
      });
    }
  }

  const { error } = await supabase.rpc("advance_case", {
    p_case_id: caseId,
    p_new_status: next,
    p_approved_at: approvedAt,
    p_expires_at: expiresAt,
    p_events: events,
    p_omit_pending: next === "vencido" || next === "rechazado",
    p_from_status: row.status,
  });
  if (error) return { ok: false, error: "error" };

  revalidatePath("/admin/expedientes");
  revalidatePath(`/admin/expedientes/${caseId}`);
  return { ok: true };
}

export async function updateCaseDetails(
  caseId: string,
  patch: {
    codigo_vinculacion?: string | null;
    approved_at?: string | null;
    expires_at?: string | null;
    credential_url?: string | null;
    notes?: string | null;
    rejection_reason?: string | null;
  },
): Promise<{ ok: boolean; error?: string }> {
  const scope = await casesScope();
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "no_autorizado" };
  if (scope !== "all") {
    const { data: own } = await supabase.from("reprocann_cases").select("doctor_id").eq("id", caseId).maybeSingle();
    if (!own || !allowsDoctor(scope, (own as { doctor_id: string | null }).doctor_id ?? "")) {
      return { ok: false, error: "no_autorizado" };
    }
  }

  const url = blank(patch.credential_url);
  if (url && !isSafeHttpUrl(url)) return { ok: false, error: "url_invalida" };

  const update: Record<string, unknown> = {};
  const fields = {
    codigo_vinculacion: blank(patch.codigo_vinculacion),
    approved_at: blank(patch.approved_at),
    expires_at: blank(patch.expires_at),
    credential_url: url,
    notes: blank(patch.notes),
    rejection_reason: blank(patch.rejection_reason),
  };
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) update[k] = v;
  if (Object.keys(update).length === 0) return { ok: true };

  const { data, error: selErr } = await supabase
    .from("reprocann_cases")
    .select("status,approved_at,expires_at")
    .eq("id", caseId)
    .maybeSingle();
  if (selErr) return { ok: false, error: "error" };
  const cur = data as {
    status: CaseStatus;
    approved_at: string | null;
    expires_at: string | null;
  } | null;
  if (!cur) return { ok: false, error: "no_encontrado" };

  const { error } = await supabase
    .from("reprocann_cases")
    .update(update)
    .eq("id", caseId);
  if (error) return { ok: false, error: "error" };

  const datesChanged =
    ("approved_at" in update && update.approved_at !== cur.approved_at) ||
    ("expires_at" in update && update.expires_at !== cur.expires_at);
  if (cur.status === "aprobado" && datesChanged) {
    const expiresAt =
      "expires_at" in update ? (update.expires_at as string | null) : cur.expires_at;
    const { error: rqErr } = await supabase.rpc("requeue_reminders", {
      p_case_id: caseId,
      p_events: expiresAt ? reminderEvents(expiresAt) : [],
    });
    if (rqErr) return { ok: false, error: "recordatorios_error" };
  }

  revalidatePath("/admin/expedientes");
  revalidatePath(`/admin/expedientes/${caseId}`);
  return { ok: true };
}

type RawCase = Omit<CaseRow, "display_name" | "phone" | "email"> & {
  contact: { display_name: string | null; phone: string | null; email: string | null } | null;
};

export async function listCases(filter?: {
  status?: CaseStatus;
  q?: string;
  expiringBefore?: string;
}): Promise<CaseRow[]> {
  const scope = await casesScope();
  if (scope === null) return [];
  const { supabase, user } = await getUser();
  if (!user) return [];
  let query = supabase
    .from("reprocann_cases")
    .select(
      "id,contact_id,member_id,doctor_id,status,approved_at,expires_at,created_at,contact:contacts(display_name,phone,email)",
    )
    .order("created_at", { ascending: false });
  if (scope !== "all") query = query.eq("doctor_id", scope);
  if (filter?.status) query = query.eq("status", filter.status);
  if (filter?.expiringBefore) query = query.lte("expires_at", filter.expiringBefore);
  const { data } = await query;

  const rows = ((data ?? []) as unknown as RawCase[]).map(
    ({ contact, ...c }): CaseRow => ({
      ...c,
      display_name: contact?.display_name ?? null,
      phone: contact?.phone ?? null,
      email: contact?.email ?? null,
    }),
  );
  const q = filter?.q?.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((r) =>
    [r.display_name, r.email, r.phone].some((v) => v?.toLowerCase().includes(q)),
  );
}

export async function getCase(id: string): Promise<CaseDetail | null> {
  const scope = await casesScope();
  const { supabase, user } = await getUser();
  if (!user) return null;
  const { data } = await supabase
    .from("reprocann_cases")
    .select(
      "*,contact:contacts(id,display_name,phone,email),member:members(id,first_name,last_name),doctor:doctors(id,full_name),appointment:appointments(id,starts_at)",
    )
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  if (!allowsDoctor(scope, (data as { doctor_id: string | null }).doctor_id ?? "")) return null;
  const { data: events } = await supabase
    .from("case_events")
    .select("*")
    .eq("case_id", id)
    .order("created_at", { ascending: true });
  return {
    ...(data as unknown as Omit<CaseDetail, "events">),
    events: (events ?? []) as CaseEventRow[],
  };
}

export async function listPendingEvents(filter?: {
  dueBefore?: string;
}): Promise<PendingEventRow[]> {
  if ((await casesScope()) !== "all") return [];
  const { supabase, user } = await getUser();
  if (!user) return [];
  let query = supabase
    .from("case_events")
    .select("*,case:reprocann_cases(id,status,contact:contacts(display_name))")
    .eq("status", "pendiente")
    .eq("type", "recordatorio_renovacion")
    .order("scheduled_for", { ascending: true });
  if (filter?.dueBefore) query = query.lte("scheduled_for", filter.dueBefore);
  const { data } = await query;
  return (data ?? []) as unknown as PendingEventRow[];
}
