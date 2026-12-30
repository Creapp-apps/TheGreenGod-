"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { can, normalizeRole } from "@/lib/auth/permissions";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { canSetLeadStatus } from "@/lib/leads/status";
import { leadEditSchema, type LeadEditInput } from "@/lib/leads/edit";
import type { LeadFilters } from "@/lib/leads/filters";
import { getClubTz } from "@/lib/time/zone";

const PAGE_SIZE = 25 as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = { ok: false, error: "no_encontrado" } as const;

export type LeadRow = {
  id: string;
  status: string;
  channel_source: string | null;
  created_at: string;
  contact: {
    display_name: string | null;
    phone: string | null;
    email: string | null;
  } | null;
  assignee: { id: string; full_name: string | null } | null;
  converted_member_id: string | null;
};

export type LeadDetail = {
  id: string;
  status: string;
  channel_source: string | null;
  created_at: string;
  contact_id: string | null;
  notes: string | null;
  converted_member_id: string | null;
  codigo_vinculacion: string | null;
  dni: string | null;
  edad: number | null;
  domicilio: string | null;
  localidad: string | null;
  provincia: string | null;
  medico_tratante: string | null;
  medico_matricula: string | null;
  diagnostico: string | null;
  dj_firma: string | null;
  dj_firmada_at: string | null;
  dj_version: string | null;
  /** Cuándo firmó la nota de solicitud de membresía (lead_firmas); null si no la firmó o la migración 0099 no está aplicada. */
  solicitud_firmada_at?: string | null;
  /** Consentimiento informado que subió la persona (migración 0081); null si no hay o la columna no existe. */
  consentimiento_doc?: { file: string; name: string; check?: { status: string; motivo?: string } } | null;
  contact: {
    display_name: string | null;
    phone: string | null;
    email: string | null;
  } | null;
  assignee: { id: string; full_name: string | null } | null;
  consents: { kind: string; accepted_at: string }[];
  events: {
    kind: string;
    data: Record<string, unknown> | null;
    created_at: string;
    actor: { full_name: string | null } | null;
  }[];
};

// Sin `notes`: puede contener PII ("DNI: …"); solo se ve en el drawer.
const LEAD_COLS =
  "id,status,channel_source,created_at,converted_member_id";
const ASSIGNEE = "assignee:profiles!leads_assigned_to_fkey(id,full_name)";
const CONTACT_COLS = "display_name,phone,email";

export async function getLeads(filters: LeadFilters): Promise<{
  rows: LeadRow[];
  total: number;
  page: number;
  pageSize: 25;
}> {
  const { tenantId, id: sessionUserId } = await requirePermission("bandeja");
  const supabase = getTenantDb(tenantId);

  const q = filters.q?.replace(/[,()%*"\\_]/g, " ").trim();
  // !inner solo con búsqueda: filtra los leads padre (y el count) por el contacto.
  // Sin q se usa join externo para no excluir leads sin contacto.
  const contactEmbed = q
    ? `contacts!inner(${CONTACT_COLS})`
    : `contacts(${CONTACT_COLS})`;

  let query = supabase
    .from("leads")
    .select(`${LEAD_COLS},${contactEmbed},${ASSIGNEE}`, { count: "exact" });

  if (filters.channel === "none") query = query.is("channel_source", null);
  else if (filters.channel) query = query.eq("channel_source", filters.channel);
  if (filters.status) query = query.eq("status", filters.status);

  if (filters.assigned === "none") {
    query = query.is("assigned_to", null);
  } else if (filters.assigned === "me") {
    query = query.eq("assigned_to", sessionUserId);
  } else if (filters.assigned) {
    query = query.eq("assigned_to", filters.assigned);
  }

  if (q) {
    query = query.or(
      `display_name.ilike.*${q}*,email.ilike.*${q}*,phone.ilike.*${q}*`,
      { referencedTable: "contacts" },
    );
  }

  const from = (filters.page - 1) * PAGE_SIZE;
  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + PAGE_SIZE - 1);

  if (error) {
    console.error("[leads-lista] getLeads falló", { filters, error });
    return { rows: [], total: 0, page: filters.page, pageSize: PAGE_SIZE };
  }

  type RawRow = Omit<LeadRow, "contact"> & { contacts: LeadRow["contact"] };
  const rows = ((data ?? []) as unknown as RawRow[]).map((r) => ({
    id: r.id,
    status: r.status,
    channel_source: r.channel_source ?? null,
    created_at: r.created_at,
    contact: r.contacts ?? null,
    assignee: r.assignee ?? null,
    converted_member_id: r.converted_member_id ?? null,
  }));

  return { rows, total: count ?? 0, page: filters.page, pageSize: PAGE_SIZE };
}

type Supabase = TenantDb;
type AssignableUsers = { id: string; full_name: string | null }[];

async function fetchAssignableUsers(supabase: Supabase): Promise<AssignableUsers> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id,full_name")
    // Solo quienes operan la bandeja (incluye los roles legados hasta aplicar la migración 0024).
    .in("role", ["presidente", "administracion", "admin", "agente"])
    .order("full_name", { ascending: true });
  if (error) console.error("[leads-lista] getAssignableUsers falló", error);
  return (data ?? []) as AssignableUsers;
}

// lead y lead_events no dependen entre sí: van en paralelo. Solo consents
// necesita contact_id, así que corre después (2 rondas en vez de 3).
async function fetchLeadDetail(
  supabase: Supabase,
  leadId: string,
): Promise<LeadDetail | null> {
  const [leadRes, events] = await Promise.all([
    supabase
      .from("leads")
      .select(
        `${LEAD_COLS},contact_id,notes,codigo_vinculacion,dni,edad,domicilio,localidad,provincia,medico_tratante,medico_matricula,diagnostico,dj_firma,dj_firmada_at,dj_version,contact:contacts(${CONTACT_COLS}),${ASSIGNEE}`,
      )
      .eq("id", leadId)
      .maybeSingle(),
    supabase
      .from("lead_events")
      .select("kind,data,created_at,actor:profiles!lead_events_actor_id_fkey(full_name)")
      .eq("lead_id", leadId)
      .order("created_at", { ascending: true }),
  ]);

  const { data, error } = leadRes;
  if (error) {
    console.error("[leads-lista] getLeadDetail falló", { leadId, error });
    return null;
  }
  if (!data) return null;
  const lead = data as unknown as Omit<LeadDetail, "consents" | "events">;

  const consents = lead.contact_id
    ? await supabase
        .from("consents")
        .select("kind,accepted_at")
        .eq("contact_id", lead.contact_id)
        .order("accepted_at", { ascending: true })
    : { data: [], error: null };

  if (consents.error)
    console.error("[leads-lista] consents falló", { leadId, error: consents.error });
  if (events.error)
    console.error("[leads-lista] lead_events falló", { leadId, error: events.error });

  // Aparte y de mejor esfuerzo: si la migración 0081 no está aplicada, el panel sigue funcionando.
  const docRes = await Promise.resolve(supabase.from("leads").select("consentimiento_doc").eq("id", leadId).maybeSingle()).catch(() => null);
  const cd = (docRes?.data as { consentimiento_doc?: { file?: unknown; name?: unknown; check?: { status?: unknown; motivo?: unknown } } | null } | null)?.consentimiento_doc;
  const consentimiento_doc =
    cd && typeof cd.file === "string"
      ? { file: cd.file, name: typeof cd.name === "string" ? cd.name : "", ...(typeof cd.check?.status === "string" ? { check: { status: cd.check.status, ...(typeof cd.check.motivo === "string" ? { motivo: cd.check.motivo } : {}) } } : {}) }
      : null;

  // También aparte y de mejor esfuerzo (migración 0099): solo la fecha; la firma y el texto se leen en la ruta del PDF.
  const solRes = await Promise.resolve(supabase.from("lead_firmas").select("firmada_at").eq("lead_id", leadId).eq("kind", "solicitud_alta").maybeSingle()).catch(() => null);
  const solicitud_firmada_at = (solRes?.data as { firmada_at?: string } | null)?.firmada_at ?? null;

  return {
    ...lead,
    consentimiento_doc,
    solicitud_firmada_at,
    contact: lead.contact ?? null,
    assignee: lead.assignee ?? null,
    consents: (consents.data ?? []) as LeadDetail["consents"],
    events: (events.data ?? []) as unknown as LeadDetail["events"],
  };
}

export async function getAssignableUsers(): Promise<AssignableUsers> {
  const { tenantId } = await requirePermission("bandeja");
  return fetchAssignableUsers(getTenantDb(tenantId));
}

export async function getLeadDetail(
  leadId: string,
): Promise<LeadDetail | null> {
  const { tenantId } = await requirePermission("bandeja");
  if (!UUID.test(leadId)) return null;
  return fetchLeadDetail(getTenantDb(tenantId), leadId);
}

/** Detalle del lead + usuarios asignables, los dos de la ONG de la sesión (en paralelo). */
export async function getLeadDrawerData(
  leadId: string,
): Promise<{ detail: LeadDetail | null; users: AssignableUsers }> {
  const { tenantId } = await requirePermission("bandeja");
  const db = getTenantDb(tenantId);
  const [detail, users] = await Promise.all([
    UUID.test(leadId) ? fetchLeadDetail(db, leadId) : Promise.resolve(null),
    fetchAssignableUsers(db),
  ]);
  return { detail, users };
}

/**
 * Turno web de un lead de la bandeja: lo que necesita el panel de verificación (comprobante, datos y ficha).
 * Null si la persona no tiene turno vigente o quien consulta no ve ese turno (mismo alcance que la agenda).
 */
export async function getLeadTurno(leadId: string): Promise<{ appointment: import("@/app/admin/turnos/actions").AppointmentRow; patient: string; whenLabel: string; code?: string } | null> {
  const { tenantId } = await requirePermission("bandeja");
  if (!UUID.test(leadId)) return null;
  const db = getTenantDb(tenantId);
  const { data: lead } = await db.from("leads").select("contact_id,contacts(display_name)").eq("id", leadId).maybeSingle();
  const l = lead as unknown as { contact_id: string | null; contacts: { display_name: string | null } | null } | null;
  if (!l?.contact_id) return null;
  const { data: appt } = await db.from("appointments").select("id").eq("contact_id", l.contact_id).in("status", ["pendiente_pago", "confirmado"]).order("starts_at", { ascending: false }).limit(1).maybeSingle();
  const id = (appt as { id: string } | null)?.id;
  if (!id) return null;
  const { getAppointment, getLinkCodes } = await import("@/app/admin/turnos/actions");
  const appointment = await getAppointment(id).catch(() => null);
  if (!appointment) return null;
  const [tz, codes] = await Promise.all([getClubTz(db), getLinkCodes([l.contact_id]).catch(() => ({}) as Record<string, string>)]);
  const whenLabel = new Intl.DateTimeFormat("es-AR", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(appointment.starts_at));
  return { appointment, patient: l.contacts?.display_name?.trim() || "Paciente", whenLabel, code: codes[l.contact_id] };
}

type MutationResult = { ok: boolean; error?: string };

async function recordEvent(
  supabase: TenantDb,
  event: {
    lead_id: string;
    actor_id: string;
    kind: "asignacion" | "status" | "nota";
    data: Record<string, unknown>;
  },
): Promise<boolean> {
  const { error } = await supabase.from("lead_events").insert(event as never);
  if (error) {
    console.error("[leads-lista] lead_events insert falló", {
      kind: event.kind,
      lead_id: event.lead_id,
      error,
    });
  }
  return !error;
}

export async function assignLead(
  leadId: string,
  userId: string | null,
): Promise<MutationResult> {
  const { tenantId, id: actorId } = await requirePermission("bandeja");
  if (!UUID.test(leadId)) return NOT_FOUND;
  const supabase = getTenantDb(tenantId);
  // El lead tiene que ser de la ONG de la sesión ANTES de cualquier escritura.
  const { data: own } = await supabase.from("leads").select("id").eq("id", leadId).maybeSingle();
  if (!own) return NOT_FOUND;

  if (userId) {
    // Solo se asigna a quien opera la bandeja.
    // `profiles` por getTenantDb: un usuario de otra ONG no existe acá y da `destino_invalido`.
    const { data: target } = UUID.test(userId)
      ? await supabase.from("profiles").select("role").eq("id", userId).maybeSingle()
      : { data: null };
    if (!can(normalizeRole((target as { role: string } | null)?.role), "bandeja")) {
      return { ok: false, error: "destino_invalido" };
    }
  }

  const { data, error } = await supabase
    .from("leads")
    .update({ assigned_to: userId })
    .eq("id", leadId)
    .select("id");
  if (error) console.error("[leads-lista] assignLead falló", { leadId, error });
  // RLS que bloquea devuelve 0 filas sin error.
  if (error || !data || data.length === 0)
    return { ok: false, error: "No se pudo asignar el lead." };

  // Auditoría deliberadamente best-effort: se loguea y no es fatal.
  await recordEvent(supabase, {
    lead_id: leadId,
    actor_id: actorId,
    kind: "asignacion",
    data: { assigned_to: userId },
  });
  revalidatePath("/admin/leads");
  return { ok: true };
}

/**
 * «Marcar como visto»: la solicitud web deja de figurar como «nuevo» (apaga la alerta pulsante y el contador de la bandeja y el
 * menú) y pasa a «en seguimiento». Sin ids, marca todas las solicitudes web nuevas.
 */
export async function markLeadsSeen(ids?: string[]): Promise<{ ok: boolean; count: number }> {
  const { tenantId } = await requirePermission("bandeja");
  const supabase = getTenantDb(tenantId);
  const valid = (ids ?? []).filter((i) => UUID.test(i));
  if (ids && valid.length === 0) return { ok: false, count: 0 };
  let q = supabase.from("leads").update({ status: "en_seguimiento" }).eq("status", "nuevo").is("converted_member_id", null);
  q = ids ? q.in("id", valid) : q.in("channel_source", ["web", "asociacion", "consulta"]);
  const { data, error } = await q.select("id");
  if (error) {
    console.error("[leads-lista] markLeadsSeen falló", error);
    return { ok: false, count: 0 };
  }
  revalidatePath("/admin/leads");
  revalidatePath("/admin");
  return { ok: true, count: data?.length ?? 0 };
}

export async function setLeadStatus(
  leadId: string,
  status: string,
): Promise<MutationResult> {
  const { tenantId, id: actorId } = await requirePermission("bandeja");
  if (!UUID.test(leadId)) return NOT_FOUND;
  const supabase = getTenantDb(tenantId);

  const { data: lead, error: readError } = await supabase
    .from("leads")
    .select("status,converted_member_id")
    .eq("id", leadId)
    .maybeSingle();
  if (readError)
    console.error("[leads-lista] setLeadStatus lectura falló", { leadId, readError });
  if (readError || !lead) return NOT_FOUND;

  // Guard server-side: no se confía en la UI.
  if (!canSetLeadStatus(lead.status, status, { converted: !!lead.converted_member_id }))
    return { ok: false, error: "status_invalido" };

  const { data, error } = await supabase
    .from("leads")
    .update({ status })
    .eq("id", leadId)
    .select("id");
  if (error) console.error("[leads-lista] setLeadStatus falló", { leadId, error });
  if (error || !data || data.length === 0)
    return { ok: false, error: "No se pudo cambiar el estado." };

  // Auditoría deliberadamente best-effort: se loguea y no es fatal.
  await recordEvent(supabase, {
    lead_id: leadId,
    actor_id: actorId,
    kind: "status",
    data: { from: lead.status, to: status },
  });
  revalidatePath("/admin/leads");
  return { ok: true };
}

export async function addLeadNote(
  leadId: string,
  text: string,
): Promise<MutationResult> {
  const { tenantId, id: actorId } = await requirePermission("bandeja");
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: "texto_vacio" };
  if (!UUID.test(leadId)) return NOT_FOUND;
  const supabase = getTenantDb(tenantId);
  const { data: own } = await supabase.from("leads").select("id").eq("id", leadId).maybeSingle();
  if (!own) return NOT_FOUND;

  const ok = await recordEvent(supabase, {
    lead_id: leadId,
    actor_id: actorId,
    kind: "nota",
    data: { text: trimmed },
  });
  if (!ok) return { ok: false, error: "No se pudo guardar la nota." };
  revalidatePath("/admin/leads");
  return { ok: true };
}

/** Edita los datos del contacto y los cargados en el formulario. Cualquier staff. */
export async function updateLead(
  leadId: string,
  input: LeadEditInput,
): Promise<{ ok: boolean; error?: string; fieldErrors?: Record<string, string> }> {
  const { tenantId } = await requirePermission("bandeja");
  if (!UUID.test(leadId)) return NOT_FOUND;
  const parsed = leadEditSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const k = String(issue.path[0] ?? "");
      if (k && !fieldErrors[k]) fieldErrors[k] = issue.message;
    }
    return { ok: false, error: "datos_invalidos", fieldErrors };
  }
  const { display_name, phone, email, ...leadFields } = parsed.data;

  const supabase = getTenantDb(tenantId);
  const { data: lead, error: readError } = await supabase
    .from("leads")
    .select("contact_id")
    .eq("id", leadId)
    .maybeSingle();
  if (readError || !lead) return NOT_FOUND;

  if (lead.contact_id) {
    const { error } = await supabase
      .from("contacts")
      .update({ display_name, phone, email })
      .eq("id", lead.contact_id);
    if (error) {
      console.error("[leads-lista] updateLead contacto falló", { leadId, error });
      return { ok: false, error: "No se pudo guardar el contacto. ¿El email o teléfono ya existe en otro contacto?" };
    }
  }
  const { data, error } = await supabase.from("leads").update(leadFields).eq("id", leadId).select("id");
  if (error || !data || data.length === 0) {
    console.error("[leads-lista] updateLead falló", { leadId, error });
    return { ok: false, error: "No se pudieron guardar los cambios." };
  }
  revalidatePath("/admin/leads");
  return { ok: true };
}

/** Elimina un lead (y su historial, por cascada). Solo admin. Los leads ya convertidos a socio no se borran. */
export async function deleteLead(leadId: string): Promise<MutationResult> {
  const { tenantId } = await requirePermission("eliminar");
  if (!UUID.test(leadId)) return NOT_FOUND;
  const db = getTenantDb(tenantId);
  const { data: lead, error: readError } = await db
    .from("leads")
    .select("id,converted_member_id")
    .eq("id", leadId)
    .maybeSingle();
  if (readError || !lead) return NOT_FOUND;
  if (lead.converted_member_id)
    return { ok: false, error: "Este lead ya fue convertido a socio: no se puede eliminar." };

  const { data, error } = await db.from("leads").delete().eq("id", leadId).select("id");
  if (error || !data || data.length === 0) {
    console.error("[leads-lista] deleteLead falló", { leadId, error });
    return { ok: false, error: "No se pudo eliminar el lead." };
  }
  // Sin revalidatePath: refrescaría la Bandeja al instante y cortaría la animación de salida;
  // los clientes hacen router.refresh() cuando termina.
  return { ok: true };
}
