"use server";

import { BOARD_STEPS } from "@/lib/incorporacion/steps";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import {
  conversationToItem,
  leadToItem,
  mergeInbox,
  type ConvRow,
  type InboxItem,
  type LeadRowLike,
} from "@/lib/inbox/items";
import type { LeadFilters } from "@/lib/leads/filters";

const CONV_SELECT =
  "id,channel,external_id,contact_name,contact_handle,last_message_at,last_message_preview,last_inbound_at,unread,bot_active,handled_by,assigned_to,starred_at,lead_id,lead:leads(status,classification,converted_member_id,channel_source)";
const WEB_SOURCES = ["web", "asociacion"];
const LEAD_CAP = 200;

export type Staff = { id: string; full_name: string | null; role: string };
export type InboxResult = {
  items: InboxItem[];
  staff: Staff[];
  webPending: number;
  webTotal: number;
  /** Conversaciones cuyos MENSAJES contienen la búsqueda (solo si hay búsqueda de 3+ letras). */
  messageMatchIds: string[];
};

// Inbound unificado: conversaciones de canales + leads web/asociación.
// Los filtros (estado/clasificación/asignado/búsqueda) se aplican server-side a
// la fuente `leads` sobre todo el histórico (hasta LEAD_CAP por consulta filtrada),
// para no perder alcance respecto de la tabla Leads. Las conversaciones se cargan
// completas y el cliente las filtra/paginaciona junto con los leads.
export async function getInbox(filters: LeadFilters): Promise<InboxResult> {
  // permiso de rol ANTES de leer (getTenantDb no mira el rol; antes también lo frenaba la RLS con can_front_office)
  const me = await requirePermission("bandeja");
  const supabase = getTenantDb(me.tenantId);

  const q = filters.q?.replace(/[,()%*"\\_]/g, " ").trim();
  const contactEmbed = q
    ? "contacts!inner(display_name,phone,email)"
    : "contacts(display_name,phone,email)";

  let leadQuery = supabase
    .from("leads")
    .select(
      `id,status,classification,channel_source,notes,created_at,converted_member_id,${contactEmbed},assignee:profiles!leads_assigned_to_fkey(id,full_name)`,
      { count: "exact" },
    )
    .in("channel_source", WEB_SOURCES);

  if (filters.status) leadQuery = leadQuery.eq("status", filters.status);
  if (filters.classification) leadQuery = leadQuery.eq("classification", filters.classification);
  if (filters.assigned === "none") {
    leadQuery = leadQuery.is("assigned_to", null);
  } else if (filters.assigned === "me") {
    leadQuery = leadQuery.eq("assigned_to", me.id);
  } else if (filters.assigned) {
    leadQuery = leadQuery.eq("assigned_to", filters.assigned);
  }
  if (q) {
    leadQuery = leadQuery.or(
      `display_name.ilike.*${q}*,email.ilike.*${q}*,phone.ilike.*${q}*`,
      { referencedTable: "contacts" },
    );
  }
  leadQuery = leadQuery.order("created_at", { ascending: false }).range(0, LEAD_CAP - 1);

  // Búsqueda dentro de los mensajes: ids de las conversaciones donde aparece el texto (más recientes primero).
  const messageSearch = async (): Promise<string[]> => {
    if (!q || q.length < 3) return [];
    const { data } = await supabase
      .from("messages")
      .select("conversation_id")
      .ilike("text", `%${q}%`)
      .order("created_at", { ascending: false })
      .limit(300);
    return [...new Set(((data ?? []) as { conversation_id: string }[]).map((m) => m.conversation_id))];
  };

  const [{ data: convs }, { data: leads, count: webTotal }, { data: staff }, { count: webPending }, messageMatchIds] =
    await Promise.all([
      supabase
        .from("conversations")
        .select(CONV_SELECT)
        .order("last_message_at", { ascending: false, nullsFirst: false }),
      leadQuery,
      supabase.from("profiles").select("id,full_name,role"),
      supabase
        .from("leads")
        .select("id", { count: "exact", head: true })
        .in("channel_source", WEB_SOURCES)
        .eq("status", "nuevo"),
      messageSearch(),
    ]);

  // Messenger es un canal descontinuado: los chats viejos quedan guardados pero no se muestran.
  const convItems = ((convs ?? []) as unknown as ConvRow[])
    .filter((c) => c.channel !== "messenger")
    .map(conversationToItem);
  // Chats cuya persona ya está en el tablero de Incorporación (para el semáforo: verde).
  const leadIds = convItems.map((c) => c.lead_id).filter((id): id is string => !!id);
  if (leadIds.length > 0) {
    const { data: onb } = await supabase.from("member_onboarding").select("lead_id,step").in("lead_id", leadIds).in("step", [...BOARD_STEPS]);
    const stepByLead = new Map(((onb ?? []) as { lead_id: string; step: string }[]).map((r) => [r.lead_id, r.step]));
    for (const c of convItems) if (c.lead_id && stepByLead.has(c.lead_id)) c.onboarding_step = stepByLead.get(c.lead_id)!;
  }
  type RawLead = Omit<LeadRowLike, "contact"> & { contacts: LeadRowLike["contact"] };
  const leadItems = ((leads ?? []) as unknown as RawLead[]).map((r) =>
    leadToItem({ ...r, contact: r.contacts ?? null }),
  );

  return {
    items: mergeInbox([...convItems, ...leadItems]),
    staff: (staff ?? []) as Staff[],
    webPending: webPending ?? 0,
    webTotal: webTotal ?? leadItems.length,
    messageMatchIds,
  };
}
