"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission, requireUser } from "@/lib/auth/roles";
import { can, normalizeRole } from "@/lib/auth/permissions";
import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canSetLeadStatus } from "@/lib/leads/status";
import { leadEditSchema, type LeadEditInput } from "@/lib/leads/edit";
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
  domicilio: string | null;
  localidad: string | null;
  provincia: string | null;
  medico_tratante: string | null;
  medico_matricula: string | null;
  diagnostico: string | null;
  dj_firma: string | null;
  dj_firmada_at: string | null;
  dj_version: string | null;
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
  await requirePermission("bandeja");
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

type Supabase = Awaited<ReturnType<typeof createServerClient>>;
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
        `${LEAD_COLS},contact_id,notes,codigo_vinculacion,numero_tramite,dni,edad,domicilio,localidad,provincia,medico_tratante,medico_matricula,diagnostico,dj_firma,dj_firmada_at,dj_version,contact:contacts(${CONTACT_COLS}),${ASSIGNEE}`,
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

  return {
    ...lead,
    contact: lead.contact ?? null,
    assignee: lead.assignee ?? null,
    consents: (consents.data ?? []) as LeadDetail["consents"],
    events: (events.data ?? []) as unknown as LeadDetail["events"],
  };
}

export async function getAssignableUsers(): Promise<AssignableUsers> {
  await requirePermission("bandeja");
  return fetchAssignableUsers(await createServerClient());
}

export async function getLeadDetail(
  leadId: string,
): Promise<LeadDetail | null> {
  await requirePermission("bandeja");
  return fetchLeadDetail(await createServerClient(), leadId);
}

/** Detalle + usuarios asignables en UNA sola ida y vuelta a la base (RPC lead_drawer).
 *  Los Server Actions se ejecutan de a uno y cada consulta a Supabase cuesta ~300 ms,
 *  así que se evita encadenar auth + perfil + lead + eventos + consentimientos. */
export async function getLeadDrawerData(
  leadId: string,
): Promise<{ detail: LeadDetail | null; users: AssignableUsers }> {
  await requirePermission("bandeja");
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("lead_drawer", { p_lead_id: leadId });
  if (error) {
    console.error("[leads-lista] lead_drawer falló", { leadId, error });
    throw new Error("lead_drawer_failed");
  }
  const res = (data ?? null) as { detail: LeadDetail | null; users: AssignableUsers } | null;
  // null = sin perfil de staff: mismo comportamiento que requirePermission (acceso denegado).
  if (!res) redirect("/acceso-denegado");
  return { detail: res.detail ?? null, users: res.users ?? [] };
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
  await requirePermission("bandeja");
  const supabase = await createServerClient();
  const actorId = await sessionActorId(supabase);
  if (!actorId) return { ok: false, error: "sin_sesion" };

  if (userId) {
    // Solo se asigna a quien opera la bandeja.
    const { data: target } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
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

export async function setLeadStatus(
  leadId: string,
  status: string,
): Promise<MutationResult> {
  await requirePermission("bandeja");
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
  revalidatePath("/admin/leads");
  return { ok: true };
}

export async function addLeadNote(
  leadId: string,
  text: string,
): Promise<MutationResult> {
  await requirePermission("bandeja");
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
  revalidatePath("/admin/leads");
  return { ok: true };
}

/** Edita los datos del contacto y los cargados en el formulario. Cualquier staff. */
export async function updateLead(
  leadId: string,
  input: LeadEditInput,
): Promise<{ ok: boolean; error?: string; fieldErrors?: Record<string, string> }> {
  await requirePermission("bandeja");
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

  const supabase = await createServerClient();
  const { data: lead, error: readError } = await supabase
    .from("leads")
    .select("contact_id")
    .eq("id", leadId)
    .maybeSingle();
  if (readError || !lead) return { ok: false, error: "lead_no_encontrado" };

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
  await requirePermission("eliminar");
  const supabase = await createServerClient();
  const { data: lead, error: readError } = await supabase
    .from("leads")
    .select("id,converted_member_id")
    .eq("id", leadId)
    .maybeSingle();
  if (readError || !lead) return { ok: false, error: "lead_no_encontrado" };
  if (lead.converted_member_id)
    return { ok: false, error: "Este lead ya fue convertido a socio: no se puede eliminar." };

  // Sin policy de DELETE para authenticated: el borrado va por service_role.
  const { data, error } = await createAdminClient().from("leads").delete().eq("id", leadId).select("id");
  if (error || !data || data.length === 0) {
    console.error("[leads-lista] deleteLead falló", { leadId, error });
    return { ok: false, error: "No se pudo eliminar el lead." };
  }
  // Sin revalidatePath: refrescaría la Bandeja al instante y cortaría la animación de salida;
  // los clientes hacen router.refresh() cuando termina.
  return { ok: true };
}
