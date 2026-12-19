"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getClubTz } from "@/lib/time/zone";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { resolveContactId } from "@/lib/socios/contacts";
import { createSigningToken, readDraft, revokeSigningLink, saveDraftField } from "@/lib/asociacion/borrador";
import { draftFromLead } from "@/lib/incorporacion/lead-draft";
import { djLinkStatus, type DjLinkRow, type DjLinkStatus } from "@/lib/asociacion/dj-estado";
import { draftToAsociacionDatos } from "@/lib/asociacion/datos";
import { buildDeclaracionJurada } from "@/lib/asociacion/declaracion-jurada";
import { djMensaje } from "@/lib/asociacion/dj-mensaje";
import { loadOrg, toPatient } from "@/lib/asociacion/submit";
import { getTenantSiteBase } from "@/lib/platform/tenants";
import { CHANNEL_SOURCE, CHANNELS, type Channel } from "@/lib/meta/types";
import { INCORPORACION_PLAN_KEY, parsePlan, type IncorporacionPlan } from "@/lib/incorporacion/plan";
import { countOverdue } from "@/lib/incorporacion/overdue";
import { decryptSecrets, encryptSecrets } from "@/lib/crypto/integration-secrets";
import { findTwinLead, type TwinLead } from "@/lib/incorporacion/twin";
import { describeDraft } from "@/lib/asociacion/datos-tramite";
import { buildRequestData, REQUEST_LEAD_COLUMNS, REQUEST_LEAD_COLUMNS_BASE, type CardRequestData, type RequestLeadRow } from "@/lib/incorporacion/request-data";
import { parseLegajo } from "@/lib/socios/legajo";
import { parseFiles } from "@/lib/socios/member-extras";
import { legajoRequisitos } from "@/lib/socios/legajo-estado";
import { BOARD_STEPS, CLOSED_STEPS, canMove, isOverdue, type OnboardingStep } from "@/lib/incorporacion/steps";

// Tablero de incorporación de socios. Todo va por getTenantDb con la ONG de la sesión; el permiso se pide ANTES de
// tocar la base. El tablero sigue el estado real del paciente en tres columnas (en proceso, en revisión médica,
// REPROCANN en trámite); una persona entra con «Enviar a incorporaciones» desde su chat.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTES_MAX = 2000;
const PAGE = "/admin/incorporacion";

export type BoardCard = {
  id: string;
  step: OnboardingStep;
  lead_id: string;
  member_id: string | null;
  name: string;
  phone: string | null;
  due_at: string | null;
  step_changed_at: string;
  overdue: boolean;
  assigned_to: string | null;
  notes: string | null;
  /** Chat desde donde llegó (para abrir los datos del trámite y escribirle). */
  conversation_id: string | null;
  channel: string | null;
  handle: string | null;
  email: string | null;
  /** ¿Firmó la Declaración Jurada? */
  dj_firmada: boolean;
  /** Estado del enlace de firma: vigente, vencido, firmado, dado de baja… con su historial. */
  dj_link: DjLinkStatus;
  /** Datos del trámite cargados en el bot y los que faltan (solo rótulos: nunca valores sensibles). */
  datos_completos: number;
  datos_total: number;
  faltan: string[];
  /** Legajo previo al alta: avance (n de total), cuándo se envió y cuándo lo confirmó la persona. Null si todavía no se armó. */
  legajo: { done: number; total: number; sentAt: string | null; confirmedAt: string | null; items: { key: string; label: string; ok: boolean }[] } | null;
  /** «Datos de la solicitud» ya cargados con el tablero: la ficha abre al instante, sin ir a la base. */
  request: CardRequestData | null;
  /** Turno de consulta pedido por la persona (pendiente de verificar o ya confirmado). Null si no sacó turno. */
  turno: { id: string; status: "pendiente_pago" | "confirmado"; startsAt: string } | null;
};

const SIN_NOMBRE = new Set(["", "contacto", "sin nombre"]);
// El médico y la matrícula los asigna el equipo: no se le piden a la persona.
const NO_PEDIR = new Set(["Médico/a tratante", "Matrícula del médico"]);

type MoveResult = { ok: boolean; error?: string; needs?: "convertir" };

/**
 * Lee solicitudes (`leads`) con la columna `documentos` (migración 0089). Si todavía no existe en la base, reintenta sin ella:
 * el tablero y «Datos de la solicitud» siguen andando, solo sin la lista de documentos.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
/** Leads con la nota de solicitud firmada online (lead_firmas). null si no se pudo consultar (p. ej. migración 0099 sin aplicar). */
async function solicitudesFirmadas(db: TenantDb, leadIds: string[]): Promise<Set<string> | null> {
  if (!leadIds.length) return new Set();
  const { data, error } = await db.from("lead_firmas").select("lead_id").eq("kind", "solicitud_alta").in("lead_id", leadIds);
  if (error) return null;
  return new Set(((data ?? []) as unknown as { lead_id: string }[]).map((r) => r.lead_id));
}

async function selectLeads(db: TenantDb, apply: (q: any) => PromiseLike<any>) {
  const r = await apply(db.from("leads").select(REQUEST_LEAD_COLUMNS));
  return r.error ? apply(db.from("leads").select(REQUEST_LEAD_COLUMNS_BASE)) : r;
}

async function readPlan(db: TenantDb): Promise<IncorporacionPlan> {
  const { data } = await db.from("business_settings").select("value").eq("key", INCORPORACION_PLAN_KEY).maybeSingle();
  return parsePlan(data?.value);
}

export async function getBoardPlan(): Promise<IncorporacionPlan> {
  const { tenantId } = await requirePermission("socios.editar");
  return readPlan(getTenantDb(tenantId));
}

const COLUMNS =
  "id,step,lead_id,member_id,legajo_sent_at,legajo_confirmed_at,due_at,step_changed_at,assigned_to,notes,lead:leads!member_onboarding_lead_fk(contact_id,contacts(display_name,phone))";
const CLOSED_LIMIT = 50;

export async function listBoard(): Promise<BoardCard[]> {
  const { tenantId } = await requirePermission("socios.editar");
  const db = getTenantDb(tenantId);
  // Las abiertas (las que se trabajan) se piden aparte de las cerradas: el historial no puede esconder tarjetas nuevas.
  const [open, closed] = await Promise.all([
    db.from("member_onboarding").select(COLUMNS).in("step", [...BOARD_STEPS]).order("step_changed_at", { ascending: true }).limit(500),
    db.from("member_onboarding").select(COLUMNS).in("step", [...CLOSED_STEPS]).order("step_changed_at", { ascending: false }).limit(CLOSED_LIMIT),
  ]);
  if (open.error) console.error("[incorporacion] listBoard (abiertas) falló", open.error);
  if (closed.error) console.error("[incorporacion] listBoard (cerradas) falló", closed.error);
  type Row = Omit<BoardCard, "name" | "phone" | "overdue" | "legajo" | "request" | "turno"> & {
    legajo_sent_at: string | null;
    legajo_confirmed_at: string | null;
    lead: { contact_id: string | null; contacts: { display_name: string | null; phone: string | null } | null } | null;
  };
  const rows = [
    ...((open.data ?? []) as unknown as Row[]).filter((r) => BOARD_STEPS.includes(r.step)),
    ...((closed.data ?? []) as unknown as Row[]).filter((r) => CLOSED_STEPS.includes(r.step)),
  ];
  const now = new Date();

  // Chat, borrador del bot y firma de cada persona: la ficha tiene que mostrar el estado real del trámite.
  const leadIds = [...new Set(rows.map((r) => r.lead_id))];
  type Conv = { id: string; lead_id: string; channel: string; external_id: string; contact_name: string | null; contact_handle: string | null };
  const convByLead = new Map<string, Conv>();
  const leadInfo = new Map<string, { dj: boolean; djAt: string | null; email: string | null }>();
  const requestByLead = new Map<string, CardRequestData | null>();
  const links = new Map<string, DjLinkRow>();
  const drafts = new Map<string, Record<string, string>>();
  if (leadIds.length) {
    const [convs, leads] = await Promise.all([
      db.from("conversations").select("id,lead_id,channel,external_id,contact_name,contact_handle").in("lead_id", leadIds).order("last_message_at", { ascending: false }),
      selectLeads(db, (q) => q.in("id", leadIds)),
    ]);
    for (const c of (convs.data ?? []) as unknown as Conv[]) if (!convByLead.has(c.lead_id)) convByLead.set(c.lead_id, c);
    if (leads.error) console.error("[incorporacion] listBoard (solicitudes) falló", leads.error);
    const firmadas = await solicitudesFirmadas(db, leadIds);
    for (const l of (leads.data ?? []) as unknown as (RequestLeadRow & { id: string })[]) {
      leadInfo.set(l.id, { dj: !!l.dj_firmada_at, djAt: l.dj_firmada_at, email: l.contacts?.email ?? null });
      requestByLead.set(l.id, buildRequestData(l.id, l, firmadas ? { solicitudFirmada: firmadas.has(l.id) } : {}));
    }
    const convIds = [...convByLead.values()].map((c) => c.id);
    if (convIds.length) {
      const { data } = await db.from("asociacion_borradores").select("conversation_id,data,used_at,token_hash,expires_at,code_attempts").in("conversation_id", convIds);
      for (const d of (data ?? []) as unknown as { conversation_id: string; data: Record<string, string> | null; used_at: string | null; token_hash: string | null; expires_at: string | null; code_attempts: number | null }[]) {
        if (!d.used_at && d.data) drafts.set(d.conversation_id, d.data);
        links.set(d.conversation_id, { token_hash: d.token_hash, expires_at: d.expires_at, used_at: d.used_at, code_attempts: d.code_attempts });
      }
      // Registro del enlace (migración 0077): consulta aparte, para que sin la migración el tablero siga funcionando.
      const { data: reg, error: regErr } = await db.from("asociacion_borradores").select("conversation_id,link_issued_at,link_revoked_at,link_log").in("conversation_id", convIds);
      if (!regErr) {
        for (const d of (reg ?? []) as unknown as { conversation_id: string; link_issued_at: string | null; link_revoked_at: string | null; link_log: unknown }[]) {
          links.set(d.conversation_id, { ...(links.get(d.conversation_id) ?? {}), link_issued_at: d.link_issued_at, link_revoked_at: d.link_revoked_at, link_log: d.link_log });
        }
      }
    }
  }

  // Avance del legajo de quienes ya lo están armando (una sola consulta para todo el tablero).
  const legajoByMember = new Map<string, { done: number; total: number; items: { key: string; label: string; ok: boolean }[] }>();
  const memberIds = [...new Set(rows.map((r) => r.member_id).filter((x): x is string => !!x))];
  if (memberIds.length) {
    const cultivoOng = (await loadOrg(db)).cultivo_address;
    const { data: ms } = await db.from("members").select("id,first_name,last_name,dni,birth_date,address,legajo,files").in("id", memberIds);
    // Quiénes firmaron la solicitud de membresía (lead_firmas, migración 0099): sin la tabla, nadie figura como firmada y el tablero sigue andando.
    const { data: sols } = await db.from("lead_firmas").select("lead_id").eq("kind", "solicitud_alta").in("lead_id", leadIds);
    const conSolicitud = new Set(((sols ?? []) as unknown as { lead_id: string }[]).map((x) => x.lead_id));
    for (const m of (ms ?? []) as unknown as { id: string; first_name: string; last_name: string; dni: string | null; birth_date: string | null; address: string | null; legajo: unknown; files: unknown }[]) {
      const lead = rows.find((r) => r.member_id === m.id)?.lead_id;
      const r = legajoRequisitos({
        legajo: parseLegajo(m.legajo),
        files: parseFiles(m.files),
        member: { dni: m.dni, first_name: m.first_name, last_name: m.last_name, birth_date: m.birth_date, address: m.address },
        djFirmada: lead ? (leadInfo.get(lead)?.dj ?? false) : false,
        solicitudFirmada: lead ? conSolicitud.has(lead) : false,
        cultivoOng,
      });
      legajoByMember.set(m.id, { done: r.done, total: r.total, items: r.items });
    }
  }

  // Turno de consulta de cada persona (el último pendiente o confirmado): la ficha lo muestra para verificar el comprobante y confirmar.
  const turnoByContact = new Map<string, NonNullable<BoardCard["turno"]>>();
  const contactIds = [...new Set(rows.filter((r) => BOARD_STEPS.includes(r.step)).map((r) => r.lead?.contact_id).filter((x): x is string => !!x))];
  if (contactIds.length) {
    const { data: appts } = await db.from("appointments").select("id,contact_id,status,starts_at").in("contact_id", contactIds).in("status", ["pendiente_pago", "confirmado"]).order("starts_at", { ascending: false });
    for (const a of (appts ?? []) as { id: string; contact_id: string; status: "pendiente_pago" | "confirmado"; starts_at: string }[]) {
      if (!turnoByContact.has(a.contact_id)) turnoByContact.set(a.contact_id, { id: a.id, status: a.status, startsAt: a.starts_at });
    }
  }

  return rows.map((r) => {
    const conv = convByLead.get(r.lead_id) ?? null;
    const draft = conv ? (drafts.get(conv.id) ?? null) : null;
    const info = leadInfo.get(r.lead_id);
    const dj = info?.dj ?? false;
    const tramite = draft && conv && !dj ? describeDraft(draft, conv.channel) : null;
    const fromDraft = draft ? [draft.nombre, draft.apellido].map((x) => x?.trim()).filter(Boolean).join(" ") : "";
    const contactName = r.lead?.contacts?.display_name?.trim() ?? "";
    const name =
      fromDraft || (!SIN_NOMBRE.has(contactName.toLowerCase()) ? contactName : "") || conv?.contact_name?.trim() || conv?.contact_handle?.trim() || "Sin nombre";
    const phone = draft?.telefono?.trim() || r.lead?.contacts?.phone || (conv?.channel === "whatsapp" ? `+${conv.external_id}` : null);
    return {
    id: r.id,
    step: r.step,
    lead_id: r.lead_id,
    member_id: r.member_id,
    name,
    phone,
    due_at: r.due_at,
    step_changed_at: r.step_changed_at,
    overdue: isOverdue(r, now),
    assigned_to: r.assigned_to,
    notes: r.notes,
    conversation_id: conv?.id ?? null,
    channel: conv?.channel ?? null,
    handle: conv?.contact_handle ?? null,
    email: draft?.email?.trim() || info?.email || null,
    dj_firmada: dj,
    dj_link: djLinkStatus(conv ? links.get(conv.id) : null, info?.djAt ?? null, now),
    datos_completos: tramite ? tramite.filas.filter((f) => f.value !== null && !NO_PEDIR.has(f.label)).length : 0,
    datos_total: tramite ? tramite.filas.filter((f) => !NO_PEDIR.has(f.label)).length : 0,
    faltan: tramite ? tramite.filas.filter((f) => f.value === null && !NO_PEDIR.has(f.label)).map((f) => f.label) : [],
    legajo: r.member_id && legajoByMember.has(r.member_id) ? { ...legajoByMember.get(r.member_id)!, sentAt: r.legajo_sent_at, confirmedAt: r.legajo_confirmed_at } : null,
    request: requestByLead.get(r.lead_id) ?? null,
    turno: (r.lead?.contact_id && turnoByContact.get(r.lead.contact_id)) || null,
    };
  });
}

export async function moveCard(id: string, to: OnboardingStep, note?: string): Promise<MoveResult> {
  const { tenantId } = await requirePermission("socios.editar");
  const db = getTenantDb(tenantId);
  const { data: row } = await db.from("member_onboarding").select("id,step").eq("id", id).maybeSingle();
  if (!row) return { ok: false, error: "no_encontrada" };
  const from = row.step as OnboardingStep;

  const verdict = canMove(from, to);
  if (!verdict.ok) return { ok: false, error: verdict.reason };
  // ser socio se marca convirtiendo (tiene su propio diálogo): acá solo se avisa que hay que hacerlo
  if (verdict.needs) return { ok: true, needs: verdict.needs };

  const patch: { step: OnboardingStep; step_changed_at: string; due_at: null; notes?: string } = {
    step: to,
    step_changed_at: new Date().toISOString(),
    due_at: null,
  };
  const cleanNote = note?.trim().slice(0, NOTES_MAX);
  if (cleanNote) patch.notes = cleanNote;

  // solo mueve si la tarjeta sigue en el paso que se leyó (dos pestañas a la vez)
  const { data: moved, error } = await db.from("member_onboarding").update(patch).eq("id", id).eq("step", from).select("id");
  if (error) {
    console.error("[incorporacion] moveCard falló", error);
    return { ok: false, error: "error" };
  }
  if (!moved || (Array.isArray(moved) && moved.length === 0)) return { ok: false, error: "cambio_concurrente" };
  revalidatePath(PAGE);
  return { ok: true };
}

export type SendResult = { ok: boolean; error?: string; step?: OnboardingStep; already?: boolean };

/**
 * «Enviar a incorporaciones» desde el chat: la persona queda «En proceso». Si ya está en el tablero no cambia nada
 * (devuelve en qué columna está); si la habían descartado, vuelve a «En proceso».
 */
export async function sendToOnboarding(leadId: string): Promise<SendResult> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(leadId)) return { ok: false, error: "lead_inexistente" };
  const db = getTenantDb(tenantId);
  const { data: lead } = await db.from("leads").select("id,converted_member_id").eq("id", leadId).maybeSingle();
  if (!lead) return { ok: false, error: "lead_inexistente" };
  if ((lead as { converted_member_id: string | null }).converted_member_id) return { ok: false, error: "ya_es_socio" };

  const { data: existing } = await db.from("member_onboarding").select("id,step").eq("lead_id", leadId).maybeSingle();
  const now = new Date().toISOString();
  if (existing) {
    const step = (existing as { step: OnboardingStep }).step;
    if (BOARD_STEPS.includes(step)) return { ok: true, step, already: true };
    const { error } = await db
      .from("member_onboarding")
      .update({ step: "en_proceso", step_changed_at: now, due_at: null } as never)
      .eq("id", (existing as { id: string }).id);
    if (error) {
      console.error("[incorporacion] sendToOnboarding (reabrir) falló", error);
      return { ok: false, error: "error" };
    }
  } else {
    const { error } = await db.from("member_onboarding").insert({ lead_id: leadId, step: "en_proceso", step_changed_at: now } as never);
    if (error) {
      console.error("[incorporacion] sendToOnboarding falló", error);
      return { ok: false, error: "error" };
    }
  }
  revalidatePath(PAGE);
  revalidatePath("/admin/leads");
  return { ok: true, step: "en_proceso" };
}

type ConvLite = { id: string; channel: string; external_id: string; contact_id: string | null; lead_id: string | null };

/** Solicitud de la misma persona que ya trae el trámite hecho (teléfono verificado de WhatsApp, o los datos de contacto de su solicitud). */
async function twinForConversation(db: TenantDb, c: ConvLite): Promise<TwinLead | null> {
  const phones: (string | null)[] = [c.channel === "whatsapp" ? c.external_id : null];
  const emails: (string | null)[] = [];
  let contactId = c.contact_id;
  if (c.lead_id) {
    const { data } = await db.from("leads").select("contact_id,dj_firmada_at,dni,contacts(phone,email)").eq("id", c.lead_id).maybeSingle();
    const l = data as unknown as { contact_id: string | null; dj_firmada_at: string | null; dni: string | null; contacts: { phone: string | null; email: string | null } | null } | null;
    if (l?.dj_firmada_at || l?.dni) return null; // su propia solicitud ya trae el trámite: no hay nada que unificar
    contactId = l?.contact_id ?? contactId;
    phones.push(l?.contacts?.phone ?? null);
    emails.push(l?.contacts?.email ?? null);
  } else if (contactId) {
    const { data } = await db.from("contacts").select("phone,email").eq("id", contactId).maybeSingle();
    const k = data as { phone: string | null; email: string | null } | null;
    phones.push(k?.phone ?? null);
    emails.push(k?.email ?? null);
  }
  return findTwinLead(db, { leadId: c.lead_id, contactId, phones, emails });
}

/**
 * «Enviar a incorporaciones» desde CUALQUIER chat, a voluntad del equipo (filtro manual de potenciales asociaciones).
 * Si la conversación todavía no tiene solicitud (p. ej. el bot no registró los datos), se crea el contacto y la solicitud
 * a partir del chat y se enlazan; después sigue el mismo camino que sendToOnboarding. Los datos se completan a mano.
 */
export async function sendConversationToOnboarding(conversationId: string): Promise<SendResult> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(conversationId)) return { ok: false, error: "conversacion_inexistente" };
  const db = getTenantDb(tenantId);
  const { data: conv } = await db
    .from("conversations")
    .select("id,channel,external_id,contact_name,contact_id,lead_id")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv) return { ok: false, error: "conversacion_inexistente" };
  const c = conv as { id: string; channel: string; external_id: string; contact_name: string | null; contact_id: string | null; lead_id: string | null };
  // Si la misma persona ya hizo el trámite online (declaración firmada, datos cargados), el chat se enlaza a ESA solicitud:
  // así la tarjeta nace con su declaración y sus datos, en vez de una solicitud nueva y vacía.
  const twin = await twinForConversation(db, c);
  if (twin) {
    const { error: te } = await db.from("conversations").update({ contact_id: twin.contact_id, lead_id: twin.id } as never).eq("id", c.id);
    if (te) {
      console.error("[incorporacion] sendConversationToOnboarding (gemela) falló", te);
      return { ok: false, error: "error" };
    }
    return sendToOnboarding(twin.id);
  }
  if (c.lead_id) return sendToOnboarding(c.lead_id);
  if (!(CHANNELS as readonly string[]).includes(c.channel)) return { ok: false, error: "error" };

  let contactId = c.contact_id;
  if (!contactId) {
    // Solo WhatsApp: el teléfono es el wa_id verificado; en Instagram la identidad no se verifica.
    const r = await resolveContactId(db, { email: null, phone: c.channel === "whatsapp" ? c.external_id : null, display: c.contact_name ?? "Contacto" });
    if (r.error || !r.contactId) return { ok: false, error: "error" };
    contactId = r.contactId;
  }
  const { data: lead, error } = await db
    .from("leads")
    .insert({ contact_id: contactId, channel_source: CHANNEL_SOURCE[c.channel as Channel] })
    .select("id")
    .single();
  if (error || !lead) {
    console.error("[incorporacion] sendConversationToOnboarding (lead) falló", error);
    return { ok: false, error: "error" };
  }
  const leadId = (lead as { id: string }).id;
  const { error: ue } = await db.from("conversations").update({ contact_id: contactId, lead_id: leadId }).eq("id", c.id);
  if (ue) {
    console.error("[incorporacion] sendConversationToOnboarding (enlace) falló", ue);
    return { ok: false, error: "error" };
  }
  return sendToOnboarding(leadId);
}

export type DjLinkResult =
  | { ok: true; url: string; code: string; expiresAt: string; mensaje: string }
  | { ok: false; error: "conversacion_inexistente" | "datos_incompletos" | "dj_no_disponible" | "demasiados_links" | "sin_enlace" | "error"; faltan?: string[] };

/**
 * «Generar Declaración Jurada»: link privado, de un solo uso y con código de ingreso de 6 dígitos para que la persona firme online
 * (misma firma que el link del bot). El código se muestra una sola vez: en la base queda su hash. Cada link nuevo anula el anterior.
 */
export async function generateDeclaracionJurada(conversationId: string): Promise<DjLinkResult> {
  const { tenantId, id: userId } = await requirePermission("socios.editar");
  if (!UUID.test(conversationId)) return { ok: false, error: "conversacion_inexistente" };
  const db = getTenantDb(tenantId);
  const { data: conv } = await db.from("conversations").select("id,channel,lead_id").eq("id", conversationId).maybeSingle();
  if (!conv) return { ok: false, error: "conversacion_inexistente" };

  let draft = await readDraft(db, conversationId);
  // Si el borrador no alcanza, se completa con lo que ya tiene la ficha de la persona (formulario web o datos cargados por el equipo).
  if (!draftToAsociacionDatos(draft)) {
    const leadId = (conv as { lead_id: string | null }).lead_id;
    if (leadId) {
      const r = await db.from("leads").select(REQUEST_LEAD_COLUMNS_BASE).eq("id", leadId).maybeSingle();
      const lead = r.data as unknown as RequestLeadRow | null;
      const extra = lead ? draftFromLead(draft, lead) : {};
      if (Object.keys(extra).length) {
        const merged = { ...draft, ...extra };
        if (draftToAsociacionDatos(merged)) {
          for (const [k, val] of Object.entries(extra)) await saveDraftField(db, conversationId, k, val);
          draft = merged;
        }
      }
    }
  }
  const datos = draftToAsociacionDatos(draft);
  if (!datos) {
    const faltan = describeDraft(draft, (conv as { channel: string }).channel)
      .filas.filter((f) => f.value === null && !NO_PEDIR.has(f.label))
      .map((f) => f.label);
    return { ok: false, error: "datos_incompletos", faltan };
  }
  // La declaración necesita razón social y CUIT de la ONG (Ajustes): se avisa ahora, no cuando la persona abre el link.
  if (!buildDeclaracionJurada(toPatient(datos), await loadOrg(db), new Date()).ok) return { ok: false, error: "dj_no_disponible" };

  const siteBase = await getTenantSiteBase(tenantId);
  if (!siteBase) return { ok: false, error: "sin_enlace" };
  const t = await createSigningToken(db, conversationId, new Date(), { withCode: true, by: userId });
  if (!t.ok) return { ok: false, error: "demasiados_links" };
  if (!t.code) return { ok: false, error: "error" };
  const url = `${siteBase}/asociarme/firmar/${t.token}`;
  // Se guarda cifrado para que el equipo pueda volver a verlo (best-effort: sin la clave o sin la migración 0078 sigue andando).
  try {
    const { bytes, keyVersion } = encryptSecrets(tenantId, "dj_link", { token: t.token, code: t.code });
    await db.from("asociacion_borradores").update({ link_secret: `${keyVersion}:${bytes.toString("base64")}` } as never).eq("conversation_id", conversationId);
  } catch {
    /* sin clave de cifrado o sin la columna: el código se ve solo ahora */
  }
  return { ok: true, url, code: t.code, expiresAt: t.expiresAt.toISOString(), mensaje: djMensaje({ nombre: datos.nombre, url, code: t.code, horas: 48 }) };
}

/** Vuelve a mostrar el enlace y el código de un enlace de firma vigente (solo el equipo con permiso de socios). */
export async function revealDeclaracionJurada(conversationId: string): Promise<{ ok: true; url: string; code: string; expiresAt: string } | { ok: false; error: "no_disponible" }> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(conversationId)) return { ok: false, error: "no_disponible" };
  const db = getTenantDb(tenantId);
  const { data } = await db.from("asociacion_borradores").select("link_secret,token_hash,expires_at,used_at").eq("conversation_id", conversationId).maybeSingle();
  const r = data as { link_secret: string | null; token_hash: string | null; expires_at: string | null; used_at: string | null } | null;
  if (!r?.link_secret || !r.token_hash || r.used_at || !r.expires_at || new Date(r.expires_at).getTime() <= Date.now()) return { ok: false, error: "no_disponible" };
  const siteBase = await getTenantSiteBase(tenantId);
  if (!siteBase) return { ok: false, error: "no_disponible" };
  try {
    const [v, b64] = r.link_secret.split(":");
    const s = decryptSecrets(tenantId, "dj_link", Buffer.from(b64 ?? "", "base64"), Number(v));
    if (!s.token || !s.code) return { ok: false, error: "no_disponible" };
    return { ok: true, url: `${siteBase}/asociarme/firmar/${s.token}`, code: s.code, expiresAt: r.expires_at };
  } catch {
    return { ok: false, error: "no_disponible" };
  }
}

/** «Dar de baja»: el enlace de firma vigente deja de servir de inmediato (el historial guarda quién y cuándo). */
export async function revokeDeclaracionJurada(conversationId: string): Promise<{ ok: boolean; error?: "conversacion_inexistente" | "sin_enlace_vigente" | "error" }> {
  const { tenantId, id: userId } = await requirePermission("socios.editar");
  if (!UUID.test(conversationId)) return { ok: false, error: "conversacion_inexistente" };
  try {
    const done = await revokeSigningLink(getTenantDb(tenantId), conversationId, userId);
    if (!done) return { ok: false, error: "sin_enlace_vigente" };
  } catch {
    return { ok: false, error: "error" };
  }
  revalidatePath(PAGE);
  return { ok: true };
}

export type { RequestRow, CardRequestData } from "@/lib/incorporacion/request-data";

/**
 * Todos los datos que la persona cargó en su solicitud (formulario web, o firma por enlace del bot) para darla de alta en
 * REPROCANN sin ir a buscarlos a otro lado. Null si la solicitud no trae datos. El tablero ya los trae precargados
 * (`BoardCard.request`); esta acción sirve para volver a pedirlos si la carga falló.
 */
export async function getCardRequestData(cardId: string): Promise<CardRequestData | null> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(cardId)) return null;
  const db = getTenantDb(tenantId);
  const { data: card } = await db.from("member_onboarding").select("lead_id").eq("id", cardId).maybeSingle();
  const leadId = (card as { lead_id: string } | null)?.lead_id;
  if (!leadId) return null;
  const { data } = await selectLeads(db, (q) => q.eq("id", leadId).maybeSingle());
  const firmadas = await solicitudesFirmadas(db, [leadId]);
  return data ? buildRequestData(leadId, data as unknown as RequestLeadRow, firmadas ? { solicitudFirmada: firmadas.has(leadId) } : {}) : null;
}

export type CardTwin = { djFirmadaAt: string | null } | null;

async function twinOfCard(db: TenantDb, cardId: string) {
  const { data: card } = await db.from("member_onboarding").select("id,lead_id").eq("id", cardId).maybeSingle();
  const lead = (card as { id: string; lead_id: string } | null)?.lead_id;
  if (!lead) return null;
  const { data: convs } = await db.from("conversations").select("id,channel,external_id,contact_id,lead_id").eq("lead_id", lead);
  const list = (convs ?? []) as ConvLite[];
  const base: ConvLite = list[0] ?? { id: "", channel: "", external_id: "", contact_id: null, lead_id: lead };
  // Si la persona escribió por WhatsApp, su teléfono verificado también cuenta (aunque el chat sea otro que el primero).
  const wa = list.find((x) => x.channel === "whatsapp") ?? base;
  const twin = await twinForConversation(db, { ...base, channel: wa.channel, external_id: wa.external_id });
  return twin ? { cardId, leadId: lead, twin, convIds: list.map((x) => x.id) } : null;
}

/**
 * Lo que hace falta para verificar el turno de una tarjeta desde su ficha (comprobante, datos y ficha clínica) y confirmarlo o rechazarlo.
 * Lee el turno con el mismo alcance que la agenda: quien no ve ese turno, no lo recibe.
 */
export async function getCardTurno(cardId: string): Promise<{ appointment: import("@/app/admin/turnos/actions").AppointmentRow; patient: string; whenLabel: string; code?: string } | null> {
  const { tenantId } = await requirePermission("socios.editar");
  const db = getTenantDb(tenantId);
  const { data: card } = await db.from("member_onboarding").select("lead:leads!member_onboarding_lead_fk(contact_id,contacts(display_name))").eq("id", cardId).maybeSingle();
  const lead = (card as unknown as { lead: { contact_id: string | null; contacts: { display_name: string | null } | null } | null } | null)?.lead;
  if (!lead?.contact_id) return null;
  const { data: appt } = await db.from("appointments").select("id").eq("contact_id", lead.contact_id).in("status", ["pendiente_pago", "confirmado"]).order("starts_at", { ascending: false }).limit(1).maybeSingle();
  const id = (appt as { id: string } | null)?.id;
  if (!id) return null;
  const { getAppointment, getLinkCodes } = await import("@/app/admin/turnos/actions");
  const appointment = await getAppointment(id);
  if (!appointment) return null;
  const [tz, codes] = await Promise.all([getClubTz(db), getLinkCodes([lead.contact_id])]);
  const whenLabel = new Intl.DateTimeFormat("es-AR", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(appointment.starts_at));
  return { appointment, patient: lead.contacts?.display_name?.trim() || "Paciente", whenLabel, code: codes[lead.contact_id] };
}

/** ¿Esta tarjeta tiene una solicitud gemela (la misma persona que ya hizo el trámite online)? Para avisar y ofrecer unificarlas. */
export async function getCardTwin(cardId: string): Promise<CardTwin> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(cardId)) return null;
  const t = await twinOfCard(getTenantDb(tenantId), cardId);
  return t ? { djFirmadaAt: t.twin.dj_firmada_at } : null;
}

/**
 * «Unificar»: la tarjeta pasa a la solicitud que ya trae el trámite (declaración y datos) y los chats se enlazan a ella.
 * Se conservan el paso, el responsable y las notas de la tarjeta. Si la solicitud gemela ya tenía tarjeta, queda esa.
 */
export async function mergeCardIntoTwin(cardId: string): Promise<{ ok: boolean; error?: "sin_gemela" | "error" }> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(cardId)) return { ok: false, error: "sin_gemela" };
  const db = getTenantDb(tenantId);
  const t = await twinOfCard(db, cardId);
  if (!t) return { ok: false, error: "sin_gemela" };
  for (const id of t.convIds) {
    const { error } = await db.from("conversations").update({ contact_id: t.twin.contact_id, lead_id: t.twin.id } as never).eq("id", id);
    if (error) return { ok: false, error: "error" };
  }
  const { data: dup } = await db.from("member_onboarding").select("id").eq("lead_id", t.twin.id).maybeSingle();
  const { error } = dup
    ? await db.from("member_onboarding").update({ step: "descartada", step_changed_at: new Date().toISOString(), notes: "Unificada con su solicitud completa" } as never).eq("id", cardId)
    : await db.from("member_onboarding").update({ lead_id: t.twin.id } as never).eq("id", cardId);
  if (error) return { ok: false, error: "error" };
  revalidatePath(PAGE);
  revalidatePath("/admin/leads");
  return { ok: true };
}

/** Columna en la que está un lead dentro de Incorporación (null si todavía no se envió). */
export async function getLeadOnboardingStep(leadId: string): Promise<OnboardingStep | null> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(leadId)) return null;
  const { data } = await getTenantDb(tenantId).from("member_onboarding").select("step").eq("lead_id", leadId).maybeSingle();
  const step = (data as { step: OnboardingStep } | null)?.step ?? null;
  return step && BOARD_STEPS.includes(step) ? step : null;
}

export async function assignCard(id: string, userId: string | null): Promise<{ ok: boolean }> {
  const { tenantId } = await requirePermission("socios.editar");
  const db = getTenantDb(tenantId);
  if (userId !== null) {
    if (!UUID.test(userId)) return { ok: false };
    const { data: user } = await db.from("profiles").select("id").eq("id", userId).maybeSingle();
    if (!user) return { ok: false };
  }
  const { error } = await db.from("member_onboarding").update({ assigned_to: userId }).eq("id", id);
  if (error) return { ok: false };
  revalidatePath(PAGE);
  return { ok: true };
}

export async function updateNotes(id: string, notes: string): Promise<{ ok: boolean }> {
  const { tenantId } = await requirePermission("socios.editar");
  const clean = notes.trim();
  if (clean.length > NOTES_MAX) return { ok: false };
  const { error } = await getTenantDb(tenantId).from("member_onboarding").update({ notes: clean || null }).eq("id", id).select("id");
  if (error) return { ok: false };
  revalidatePath(PAGE);
  return { ok: true };
}

export async function listAssignees(): Promise<{ id: string; full_name: string | null }[]> {
  const { tenantId } = await requirePermission("socios.editar");
  const { data, error } = await getTenantDb(tenantId)
    .from("profiles")
    .select("id,full_name")
    .in("role", ["presidente", "administracion", "medico"])
    .order("full_name", { ascending: true });
  if (error) console.error("[incorporacion] listAssignees falló", error);
  return (data ?? []) as { id: string; full_name: string | null }[];
}

/** Cantidad de tarjetas del tablero con el vencimiento pasado (aviso del Panorama). */
/** Personas en Incorporación que ya firmaron su declaración jurada y esperan que el equipo finalice su gestión. */
export async function listSignedCards(): Promise<{ id: string; name: string }[]> {
  const { tenantId } = await requirePermission("socios.editar");
  const db = getTenantDb(tenantId);
  const { data } = await db
    .from("member_onboarding")
    .select("id,lead:leads!member_onboarding_lead_fk(dj_firmada_at,contacts(display_name))")
    .in("step", [...BOARD_STEPS])
    .limit(200);
  type R = { id: string; lead: { dj_firmada_at: string | null; contacts: { display_name: string | null } | null } | null };
  return ((data ?? []) as unknown as R[])
    .filter((r) => !!r.lead?.dj_firmada_at)
    .map((r) => ({ id: r.id, name: r.lead?.contacts?.display_name?.trim() || "Sin nombre" }));
}

export async function countOverdueCards(): Promise<number> {
  const { tenantId } = await requirePermission("socios.editar");
  return countOverdue(tenantId);
}
