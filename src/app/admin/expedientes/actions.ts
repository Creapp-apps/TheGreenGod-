"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase/server";
import { requireAnyPermission, requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import type { Database } from "@/types/database.types";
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
import { sendTermsNotice } from "@/lib/expedientes/terms-notice";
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

// Lecturas y escrituras de tablas: getTenantDb con la ONG de la sesión verificada. tenant_service no mira el rol,
// así que el permiso y el alcance del médico se chequean en código ANTES de tocar la base (antes también los
// frenaba la RLS de 0025/0029). Las RPC create_case, advance_case y requeue_reminders siguen con el cliente de
// sesión: chequean el rol con current_app_role() (auth.uid()) y tenant_service no tiene usuario
// (SESSION_RPC_EXCEPTIONS en src/lib/platform/allowlist.ts).
const NOT_FOUND = { ok: false, error: "no_encontrado" } as const;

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
  const me = await requirePermission("expedientes.todos");
  const db = getTenantDb(me.tenantId);

  let contactId = input.contact.contactId;
  if (!contactId) {
    const resolved = await resolveContactId(db, {
      email: input.contact.email?.trim() || null,
      phone: input.contact.phone?.trim() || null,
      display: input.contact.display_name?.trim() || "Sin nombre",
    });
    if (resolved.error || !resolved.contactId) {
      return { ok: false, error: "contacto_error" };
    }
    contactId = resolved.contactId;
  }

  const { data, error } = await (await createServerClient()).rpc("create_case", {
    p_case: {
      contact_id: contactId,
      member_id: input.memberId ?? null,
      doctor_id: input.doctorId ?? null,
      appointment_id: input.appointmentId ?? null,
      notes: blank(input.notes) ?? null,
      created_by: me.id,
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
  return { scope: scopeDoctorId(profile, "expedientes"), db: getTenantDb(profile.tenantId), tenantId: profile.tenantId };
}

export async function advanceCaseStatus(
  caseId: string,
  event: CaseEvent,
): Promise<{ ok: boolean; error?: string }> {
  const { scope, db, tenantId } = await casesScope();
  if (scope === null) return NOT_FOUND;

  const { data, error: selErr } = await db
    .from("reprocann_cases")
    .select("status,approved_at,doctor_id")
    .eq("id", caseId)
    .maybeSingle();
  if (selErr) return { ok: false, error: "error" };
  const row = data as { status: CaseStatus; approved_at: string | null; doctor_id: string | null } | null;
  // fuera del alcance del médico = no existe para él (mismo código que un id de otra ONG)
  if (!row || !allowsDoctor(scope, row.doctor_id ?? "")) return NOT_FOUND;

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

  const { error } = await (await createServerClient()).rpc("advance_case", {
    p_case_id: caseId,
    p_new_status: next,
    p_approved_at: approvedAt,
    p_expires_at: expiresAt,
    p_events: events,
    p_omit_pending: next === "vencido" || next === "rechazado",
    p_from_status: row.status,
  });
  if (error) return { ok: false, error: "error" };

  // Etapa de consentimiento: la persona tiene que aceptar los términos en su cuenta de REPROCANN; se le avisa por mail y WhatsApp.
  if (next === "consentimiento") await sendTermsNotice(db, tenantId, caseId, "inicial");

  revalidatePath("/admin/expedientes");
  revalidatePath(`/admin/expedientes/${caseId}`);
  return { ok: true };
}

/** Reenvía a mano el aviso de «aceptá los términos en REPROCANN» (solo con el trámite en consentimiento). */
export async function resendTermsNotice(caseId: string): Promise<{ ok: boolean; email?: boolean; whatsapp?: boolean; error?: string }> {
  const { scope, db, tenantId } = await casesScope();
  if (scope === null) return NOT_FOUND;
  const { data } = await db.from("reprocann_cases").select("status,doctor_id").eq("id", caseId).maybeSingle();
  const row = data as { status: CaseStatus; doctor_id: string | null } | null;
  if (!row || !allowsDoctor(scope, row.doctor_id ?? "")) return NOT_FOUND;
  if (row.status !== "consentimiento") return { ok: false, error: "transicion_invalida" };
  const r = await sendTermsNotice(db, tenantId, caseId, "manual");
  revalidatePath(`/admin/expedientes/${caseId}`);
  return r.email || r.whatsapp ? { ok: true, ...r } : { ok: false, error: "no_enviado" };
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
  const { scope, db } = await casesScope();
  if (scope === null) return NOT_FOUND;

  const url = blank(patch.credential_url);
  if (url && !isSafeHttpUrl(url)) return { ok: false, error: "url_invalida" };

  const update: Database["public"]["Tables"]["reprocann_cases"]["Update"] = {};
  const fields = {
    codigo_vinculacion: blank(patch.codigo_vinculacion),
    approved_at: blank(patch.approved_at),
    expires_at: blank(patch.expires_at),
    credential_url: url,
    notes: blank(patch.notes),
    rejection_reason: blank(patch.rejection_reason),
  };
  for (const k of Object.keys(fields) as (keyof typeof fields)[]) if (fields[k] !== undefined) update[k] = fields[k];
  if (Object.keys(update).length === 0) return { ok: true };

  const { data, error: selErr } = await db
    .from("reprocann_cases")
    .select("status,approved_at,expires_at,doctor_id")
    .eq("id", caseId)
    .maybeSingle();
  if (selErr) return { ok: false, error: "error" };
  const cur = data as {
    status: CaseStatus;
    approved_at: string | null;
    expires_at: string | null;
    doctor_id: string | null;
  } | null;
  // fuera del alcance del médico = no existe para él (mismo código que un id de otra ONG)
  if (!cur || !allowsDoctor(scope, cur.doctor_id ?? "")) return NOT_FOUND;

  // Solo columnas de `fields` (nunca contact/member/doctor/appointment/status: con tenant_service el trigger
  // guard_medico_case_update no ve el rol). El médico escribe solo si el expediente sigue siendo suyo.
  let upd = db.from("reprocann_cases").update(update).eq("id", caseId);
  if (scope !== "all") upd = upd.eq("doctor_id", scope);
  const { error } = await upd;
  if (error) return { ok: false, error: "error" };

  const datesChanged =
    ("approved_at" in update && update.approved_at !== cur.approved_at) ||
    ("expires_at" in update && update.expires_at !== cur.expires_at);
  if (cur.status === "aprobado" && datesChanged) {
    const expiresAt =
      "expires_at" in update ? (update.expires_at as string | null) : cur.expires_at;
    const { error: rqErr } = await (await createServerClient()).rpc("requeue_reminders", {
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
  const { scope, db } = await casesScope();
  if (scope === null) return [];
  let query = db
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
  const { scope, db } = await casesScope();
  if (scope === null) return null;
  const { data } = await db
    .from("reprocann_cases")
    .select(
      "*,contact:contacts(id,display_name,phone,email),member:members(id,first_name,last_name),doctor:doctors(id,full_name),appointment:appointments(id,starts_at)",
    )
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  if (!allowsDoctor(scope, (data as { doctor_id: string | null }).doctor_id ?? "")) return null;
  const { data: events } = await db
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
  const { scope, db } = await casesScope();
  if (scope !== "all") return [];
  let query = db
    .from("case_events")
    .select("*,case:reprocann_cases(id,status,contact:contacts(display_name))")
    .eq("status", "pendiente")
    .eq("type", "recordatorio_renovacion")
    .order("scheduled_for", { ascending: true });
  if (filter?.dueBefore) query = query.lte("scheduled_for", filter.dueBefore);
  const { data } = await query;
  return (data ?? []) as unknown as PendingEventRow[];
}

/** Trámite REPROCANN de una persona (el vigente; si no hay, el más reciente). Respeta el alcance del médico. */
export async function getCaseForContact(contactId: string): Promise<CaseDetail | null> {
  const { scope, db } = await casesScope();
  if (scope === null || !/^[0-9a-f-]{36}$/i.test(contactId)) return null;
  const { data } = await db
    .from("reprocann_cases")
    .select("id,status")
    .eq("contact_id", contactId)
    .order("created_at", { ascending: false });
  const rows = (data ?? []) as { id: string; status: string }[];
  const pick = rows.find((r) => r.status !== "vencido" && r.status !== "rechazado") ?? rows[0];
  return pick ? getCase(pick.id) : null;
}

/** Estado REPROCANN vigente por contacto (para las filas de Socios). Respeta el alcance del médico. */
export async function getCaseStatusByContact(contactIds: string[]): Promise<Record<string, { status: CaseStatus; expires_at: string | null }>> {
  const { scope, db } = await casesScope();
  if (scope === null || contactIds.length === 0) return {};
  let q = db
    .from("reprocann_cases")
    .select("contact_id,status,expires_at,created_at")
    .in("contact_id", contactIds)
    .order("created_at", { ascending: true });
  if (scope !== "all") q = q.eq("doctor_id", scope);
  const { data } = await q;
  const out: Record<string, { status: CaseStatus; expires_at: string | null }> = {};
  for (const r of (data ?? []) as { contact_id: string; status: CaseStatus; expires_at: string | null }[]) {
    const prev = out[r.contact_id];
    // El vigente gana sobre uno terminal; entre iguales, el más reciente (orden ascendente).
    const terminal = r.status === "vencido" || r.status === "rechazado";
    if (!prev || !terminal || prev.status === "vencido" || prev.status === "rechazado") out[r.contact_id] = { status: r.status, expires_at: r.expires_at };
  }
  return out;
}
