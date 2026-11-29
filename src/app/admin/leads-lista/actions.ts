"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/roles";
import { createServerClient } from "@/lib/supabase/server";
import { canSetLeadStatus } from "@/lib/leads/status";
import type { LeadFilters } from "@/lib/leads/filters";

const PAGE_SIZE = 25 as const;

export type LeadRow = {
  id: string;
  status: string;
  classification: string | null;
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
  classification: string | null;
  channel_source: string | null;
  created_at: string;
  contact_id: string | null;
  notes: string | null;
  converted_member_id: string | null;
  codigo_vinculacion: string | null;
  numero_tramite: string | null;
  dni: string | null;
  edad: number | null;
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
  "id,status,classification,channel_source,created_at,converted_member_id";
const ASSIGNEE = "assignee:profiles!leads_assigned_to_fkey(id,full_name)";
const CONTACT_COLS = "display_name,phone,email";

export async function getLeads(filters: LeadFilters): Promise<{
  rows: LeadRow[];
  total: number;
  page: number;
  pageSize: 25;
}> {
  await requireRole("agente");
  const supabase = await createServerClient();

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
  if (filters.classification)
    query = query.eq("classification", filters.classification);

  if (filters.assigned === "none") {
    query = query.is("assigned_to", null);
  } else if (filters.assigned === "me") {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    query = query.eq("assigned_to", user?.id ?? "");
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
    classification: r.classification ?? null,
    channel_source: r.channel_source ?? null,
    created_at: r.created_at,
    contact: r.contacts ?? null,
    assignee: r.assignee ?? null,
    converted_member_id: r.converted_member_id ?? null,
  }));

  return { rows, total: count ?? 0, page: filters.page, pageSize: PAGE_SIZE };
}

export async function getAssignableUsers(): Promise<
  { id: string; full_name: string | null }[]
> {
  await requireRole("agente");
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id,full_name")
    .order("full_name", { ascending: true });
  if (error) console.error("[leads-lista] getAssignableUsers falló", error);
  return (data ?? []) as { id: string; full_name: string | null }[];
}

export async function getLeadDetail(
  leadId: string,
): Promise<LeadDetail | null> {
  await requireRole("agente");
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("leads")
    .select(
      `${LEAD_COLS},contact_id,notes,codigo_vinculacion,numero_tramite,dni,edad,contact:contacts(${CONTACT_COLS}),${ASSIGNEE}`,
    )
    .eq("id", leadId)
    .maybeSingle();
  if (error) {
    console.error("[leads-lista] getLeadDetail falló", { leadId, error });
    return null;
  }
  if (!data) return null;
  const lead = data as unknown as Omit<LeadDetail, "consents" | "events">;

  const consentsPromise = lead.contact_id
    ? supabase
        .from("consents")
        .select("kind,accepted_at")
        .eq("contact_id", lead.contact_id)
        .order("accepted_at", { ascending: true })
    : Promise.resolve({ data: [], error: null });

  const [consents, events] = await Promise.all([
    consentsPromise,
    supabase
      .from("lead_events")
      .select("kind,data,created_at,actor:profiles!lead_events_actor_id_fkey(full_name)")
      .eq("lead_id", leadId)
      .order("created_at", { ascending: true }),
  ]);

  if ("error" in consents && consents.error)
    console.error("[leads-lista] consents falló", { leadId, error: consents.error });
  if (events.error)
    console.error("[leads-lista] lead_events falló", { leadId, error: events.error });

  return {
    ...lead,
    contact: lead.contact ?? null,
    assignee: lead.assignee ?? null,
    consents: (consents.data ?? []) as LeadDetail["consents"],
    events: (events.data ?? []) as unknown as LeadDetail["events"],
  };
}

type MutationResult = { ok: boolean; error?: string };

async function recordEvent(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  event: {
    lead_id: string;
    actor_id: string;
    kind: "asignacion" | "status" | "nota";
    data: Record<string, unknown>;
  },
): Promise<boolean> {
  const { error } = await supabase.from("lead_events").insert(event);
  if (error) {
    console.error("[leads-lista] lead_events insert falló", {
      kind: event.kind,
      lead_id: event.lead_id,
      error,
    });
  }
  return !error;
}

/** actor_id siempre sale de la sesión, nunca de un argumento del cliente. */
async function sessionActorId(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
): Promise<string | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

export async function assignLead(
  leadId: string,
  userId: string | null,
): Promise<MutationResult> {
  await requireRole("agente");
  const supabase = await createServerClient();
  const actorId = await sessionActorId(supabase);
  if (!actorId) return { ok: false, error: "sin_sesion" };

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
  revalidatePath("/admin/leads-lista");
  return { ok: true };
}

export async function setLeadStatus(
  leadId: string,
  status: string,
): Promise<MutationResult> {
  await requireRole("agente");
  const supabase = await createServerClient();
  const actorId = await sessionActorId(supabase);
  if (!actorId) return { ok: false, error: "sin_sesion" };

  const { data: lead, error: readError } = await supabase
    .from("leads")
    .select("status,converted_member_id")
    .eq("id", leadId)
    .maybeSingle();
  if (readError)
    console.error("[leads-lista] setLeadStatus lectura falló", { leadId, readError });
  if (readError || !lead) return { ok: false, error: "lead_no_encontrado" };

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
  revalidatePath("/admin/leads-lista");
  return { ok: true };
}

export async function addLeadNote(
  leadId: string,
  text: string,
): Promise<MutationResult> {
  await requireRole("agente");
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: "texto_vacio" };
  const supabase = await createServerClient();
  const actorId = await sessionActorId(supabase);
  if (!actorId) return { ok: false, error: "sin_sesion" };

  const ok = await recordEvent(supabase, {
    lead_id: leadId,
    actor_id: actorId,
    kind: "nota",
    data: { text: trimmed },
  });
  if (!ok) return { ok: false, error: "No se pudo guardar la nota." };
  revalidatePath("/admin/leads-lista");
  return { ok: true };
}
