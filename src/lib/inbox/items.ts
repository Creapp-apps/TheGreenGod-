// Normalización del inbound a un tipo común para la Bandeja unificada.
// Une conversaciones de canales (conversations) y leads web/asociación (leads).

type LeadJoin = {
  status: string | null;
  classification: string | null;
  converted_member_id: string | null;
  channel_source: string | null;
};

export type ConvRow = {
  id: string;
  channel: string;
  external_id: string;
  contact_name: string | null;
  contact_handle: string | null;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_inbound_at: string | null;
  unread: number;
  bot_active: boolean;
  handled_by: "bot" | "human";
  assigned_to: string | null;
  starred_at?: string | null;
  lead_id: string | null;
  lead: LeadJoin | LeadJoin[] | null;
};

export type LeadRowLike = {
  id: string;
  status: string;
  classification: string | null;
  channel_source: string | null;
  notes?: string | null;
  created_at: string;
  converted_member_id: string | null;
  contact: { display_name: string | null; phone: string | null; email: string | null } | null;
  assignee: { id: string; full_name: string | null } | null;
};

// Superset de la fila cruda de conversación (para que Thread la consuma tal cual,
// incluido last_inbound_at para la ventana de 24h) + campos derivados para la lista.
export type ConversationItem = {
  kind: "conversation";
  id: string;
  channel: string;
  external_id: string;
  contact_name: string | null;
  contact_handle: string | null;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_inbound_at: string | null;
  unread: number;
  bot_active: boolean;
  handled_by: "bot" | "human";
  assigned_to: string | null;
  /** Fecha en que el equipo destacó el chat (null = sin destacar). */
  starred_at: string | null;
  lead_id: string | null;
  lead_status: string | null;
  lead_channel_source: string | null;
  converted_member_id: string | null;
  // derivados
  name: string;
  handle: string | null;
  preview: string | null;
  at: string;
  classification: string | null;
  needs_attention: boolean;
  /** Columna del tablero de Incorporación en la que está (null = no está). Lo completa getInbox. */
  onboarding_step: string | null;
};

/** Qué es la solicitud web: reserva de turno, solicitud de asociación o formulario de contacto. */
export type LeadSource = "turno" | "asociacion" | "formulario";

export function leadSource(channelSource: string | null, notes: string | null | undefined): LeadSource {
  if (channelSource === "asociacion") return "asociacion";
  // Las reservas de turno guardan «Solicitud de turno · DNI: …» (las anteriores, solo «DNI: …»).
  if (/^(Solicitud de turno · )?DNI:\s*\S/.test(notes ?? "")) return "turno";
  return "formulario";
}

export type LeadItem = {
  kind: "lead";
  id: string;
  source: LeadSource;
  channel_source: string;
  name: string;
  email: string | null;
  phone: string | null;
  preview: string | null;
  at: string;
  status: string;
  classification: string | null;
  assigned_to: string | null;
  converted_member_id: string | null;
};

export type InboxItem = ConversationItem | LeadItem;

export type InboxTab = "todos" | "instagram" | "whatsapp" | "web";

/** Nombre visible: nombre de perfil, o @usuario (Instagram), o el ID como último recurso. */
export function displayContactName(c: {
  channel: string;
  contact_name: string | null;
  contact_handle: string | null;
  external_id: string;
}): string {
  if (c.contact_name) return c.contact_name;
  if (c.contact_handle) return c.channel === "instagram" ? `@${c.contact_handle.replace(/^@/, "")}` : c.contact_handle;
  return c.external_id;
}

export function conversationToItem(raw: ConvRow): ConversationItem {
  const l = Array.isArray(raw.lead) ? raw.lead[0] : raw.lead;
  return {
    kind: "conversation",
    id: raw.id,
    channel: raw.channel,
    external_id: raw.external_id,
    contact_name: raw.contact_name,
    contact_handle: raw.contact_handle,
    last_message_at: raw.last_message_at,
    last_message_preview: raw.last_message_preview,
    last_inbound_at: raw.last_inbound_at,
    unread: raw.unread,
    bot_active: raw.bot_active,
    handled_by: raw.handled_by,
    assigned_to: raw.assigned_to,
    starred_at: raw.starred_at ?? null,
    lead_id: raw.lead_id,
    lead_status: l?.status ?? null,
    lead_channel_source: l?.channel_source ?? null,
    converted_member_id: l?.converted_member_id ?? null,
    name: displayContactName(raw),
    handle: raw.contact_handle,
    preview: raw.last_message_preview,
    at: raw.last_message_at ?? raw.last_inbound_at ?? "",
    classification: l?.classification ?? null,
    needs_attention: l?.status === "handoff" && !raw.assigned_to,
    onboarding_step: null,
  };
}

export function leadToItem(raw: LeadRowLike): LeadItem {
  return {
    kind: "lead",
    id: raw.id,
    source: leadSource(raw.channel_source, raw.notes),
    channel_source: raw.channel_source ?? "web",
    name: raw.contact?.display_name || "Sin nombre",
    email: raw.contact?.email ?? null,
    phone: raw.contact?.phone ?? null,
    preview: null,
    at: raw.created_at,
    status: raw.status,
    classification: raw.classification,
    assigned_to: raw.assignee?.id ?? null,
    converted_member_id: raw.converted_member_id,
  };
}

// Orden global por fecha descendente (ISO compara cronológicamente; "" va al final).
export function mergeInbox(items: InboxItem[]): InboxItem[] {
  return [...items].sort((a, b) => (b.at || "").localeCompare(a.at || ""));
}

export function matchesTab(item: InboxItem, tab: InboxTab): boolean {
  if (tab === "todos") return true;
  if (tab === "web") return item.kind === "lead";
  return item.kind === "conversation" && item.channel === tab;
}

export function itemAssignedTo(item: InboxItem): string | null {
  return item.assigned_to;
}
