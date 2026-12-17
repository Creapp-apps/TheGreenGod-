"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { closedConversationPatch } from "@/lib/inbox/close-chat";
import { buildResume, hasDraftData } from "@/lib/asociacion/retomar";
import { describeDraft, type DatosTramite } from "@/lib/asociacion/datos-tramite";
import { saveDraftField } from "@/lib/asociacion/borrador";
import { asocStep, asocStepsAdmin } from "@/lib/bot/flow";
import { parseLista } from "@/lib/bot/datos-lista";
import type { BotStateId } from "@/lib/bot/flow.types";
import { VENTANA_MS } from "@/lib/asociacion/confirmacion";
import { renderPlainText } from "@/lib/bot/out-message";
import { recordOutbound } from "@/lib/meta/inbox";
import { sendMessageForTenant } from "@/lib/meta/send-for-tenant";
import { parseBotState, planDevolucion } from "@/lib/bot/devolver";

type Result = { ok: boolean; error?: string };

const TAKEN_FILTER = "handled_by.eq.human,bot_active.eq.false";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * "Cerrar chat": devuelve la conversación al bot (sesión nueva, sin asignar) y, si el lead
 * estaba en handoff, lo pasa a en_seguimiento para que deje de figurar como "Requiere atención".
 * No inserta mensajes. No se registran textos ni teléfonos.
 */
export async function closeConversation(conversationId: string): Promise<Result> {
  const me = await requirePermission("bandeja");
  const failed = { ok: false, error: "No se pudo cerrar el chat." };
  // Cliente de la ONG de la sesión: una conversación de otra ONG no se ve ni se toca.
  if (!UUID.test(conversationId)) return failed;
  const supabase = getTenantDb(me.tenantId);

  // 1) Lectura con la guardia: solo chats tomados por una persona (nunca uno que atiende el bot).
  const { data: conv, error: readErr } = await supabase
    .from("conversations")
    .select("id, lead_id")
    .eq("id", conversationId)
    .or(TAKEN_FILTER)
    .maybeSingle();
  // chat de otra ONG, inexistente o atendido por el bot: sin fila.
  if (readErr || !conv) return failed;

  // 2) Lead primero: si falla, no se toca la conversación (nada queda a medias).
  // Solo se mueve si sigue en handoff; cualquier otro estado queda igual.
  const leadId = (conv as { lead_id: string | null }).lead_id;
  let leadMoved = false;
  if (leadId) {
    const { data: moved, error: leadErr } = await supabase
      .from("leads")
      .update({ status: "en_seguimiento" })
      .eq("id", leadId)
      .eq("status", "handoff")
      .select("id");
    if (leadErr) {
      console.error("[bandeja] cerrar chat: no se pudo actualizar el lead");
      return failed;
    }
    leadMoved = !!moved && moved.length > 0;
  }

  // 3) Conversación de vuelta al bot (misma guardia, por si cambió en el medio).
  const { data, error } = await supabase
    .from("conversations")
    .update(closedConversationPatch(new Date().toISOString()))
    .eq("id", conversationId)
    .or(TAKEN_FILTER)
    .select("id");
  if (error || !data || data.length === 0) return failed;

  // 4) Auditoría best-effort, solo si el lead realmente cambió (igual que setLeadStatus).
  if (leadId && leadMoved) {
    const { error: evErr } = await supabase.from("lead_events").insert({
      lead_id: leadId,
      actor_id: me.id,
      kind: "status",
      data: { from: "handoff", to: "en_seguimiento" },
    });
    if (evErr) console.error("[bandeja] cerrar chat: lead_events insert falló");
  }

  revalidatePath("/admin/leads");
  return { ok: true };
}

/**
 * Destacar / quitar el destacado de un chat (para no perderlo de vista en la lista). Cualquiera con acceso a la bandeja
 * puede hacerlo; es de toda la ONG, no personal. Solo cambia la marca: no toca el bot ni al paciente.
 */
export async function setConversationStar(conversationId: string, starred: boolean): Promise<Result> {
  const me = await requirePermission("bandeja");
  const failed = { ok: false, error: "No se pudo actualizar el destacado." };
  if (!UUID.test(conversationId)) return failed;
  const db = getTenantDb(me.tenantId);
  const { data, error } = await db
    .from("conversations")
    .update({ starred_at: starred ? new Date().toISOString() : null })
    .eq("id", conversationId)
    .select("id");
  if (error || !data || data.length === 0) return failed;
  revalidatePath("/admin/leads");
  return { ok: true };
}

const SIN_TRAMITE = "No hay un trámite guardado para retomar (los borradores sin actividad se borran a las 48 h).";

/** ¿Este chat tomado por una persona tiene un trámite de asociación a medias para retomar? Solo lectura. */
export async function puedeRetomarTramite(conversationId: string): Promise<boolean> {
  const me = await requirePermission("bandeja");
  if (!UUID.test(conversationId)) return false;
  const db = getTenantDb(me.tenantId);
  const { data: conv } = await db.from("conversations").select("id").eq("id", conversationId).or(TAKEN_FILTER).maybeSingle();
  if (!conv) return false;
  const { data: row } = await db.from("asociacion_borradores").select("data,used_at").eq("conversation_id", conversationId).maybeSingle();
  const r = row as { data: Record<string, string> | null; used_at: string | null } | null;
  return !!r && !r.used_at && hasDraftData(r.data);
}

/** Borrador de asociación de la conversación (sin firmar) o null. Solo lectura; el permiso ya se validó. */
async function borradorDe(me: { tenantId: string }, conversationId: string, opts: { vacio?: boolean } = {}) {
  const db = getTenantDb(me.tenantId);
  const { data: conv } = await db.from("conversations").select("id,channel").eq("id", conversationId).maybeSingle();
  const c = conv as { id: string; channel: string } | null;
  if (!c) return null;
  const { data: row } = await db.from("asociacion_borradores").select("data,used_at").eq("conversation_id", conversationId).maybeSingle();
  const r = row as { data: Record<string, string> | null; used_at: string | null } | null;
  // `vacio`: carga a mano cuando el bot no llegó a guardar nada (sin borrador o con uno vacío). Un trámite ya firmado nunca se reabre.
  if (r?.used_at) return null;
  if (r && hasDraftData(r.data)) return { channel: c.channel, data: r.data ?? {} };
  return opts.vacio ? { channel: c.channel, data: {} } : null;
}

/** ¿Esta conversación tiene datos de un trámite de asociación cargados por el bot? (para mostrar el botón) */
export async function tieneDatosTramite(conversationId: string): Promise<boolean> {
  const me = await requirePermission("bandeja");
  return UUID.test(conversationId) && !!(await borradorDe(me, conversationId));
}

/**
 * Lo que la persona ya cargó en el bot y lo que falta, para escribirle por privado o iniciar un alta manual.
 * Incluye datos de salud: solo staff con acceso a la bandeja (misma que ya lee el chat). No se loguea nada.
 */
export async function getDatosTramite(conversationId: string): Promise<{ ok: true; datos: DatosTramite } | { ok: false; error: string }> {
  const me = await requirePermission("bandeja");
  if (!UUID.test(conversationId)) return { ok: false, error: "No se pudieron leer los datos." };
  const b = await borradorDe(me, conversationId, { vacio: true });
  if (!b) return { ok: false, error: SIN_TRAMITE };
  return { ok: true, datos: describeDraft(b.data, b.channel) };
}

/**
 * Corrige o completa a mano un dato del trámite. Pasa por la MISMA validación que el bot (DNI, código de 13 caracteres,
 * fecha…): un valor inválido se rechaza con el mismo mensaje. Solo sobre un borrador sin firmar. Devuelve los datos al día.
 */
export async function guardarDatoTramite(
  conversationId: string,
  paso: string,
  valor: string,
): Promise<{ ok: true; datos: DatosTramite } | { ok: false; error: string }> {
  const me = await requirePermission("bandeja");
  const fail = { ok: false as const, error: "No se pudo guardar el dato." };
  if (!UUID.test(conversationId) || typeof valor !== "string") return fail;
  const step = asocStep(paso as BotStateId);
  if (!step) return fail;
  const b = await borradorDe(me, conversationId, { vacio: true });
  if (!b) return { ok: false, error: SIN_TRAMITE };
  const r = step.parse(valor.trim());
  if (!r.ok) return { ok: false, error: r.error };
  const db = getTenantDb(me.tenantId);
  try {
    for (const [field, value] of Object.entries(r.value)) await saveDraftField(db, conversationId, field, value);
  } catch {
    console.error("[bandeja] guardar dato del trámite falló");
    return fail;
  }
  const after = await borradorDe(me, conversationId, { vacio: true });
  return after ? { ok: true, datos: describeDraft(after.data, after.channel) } : fail;
}

/**
 * Carga de una vez la lista «Rótulo: valor» que la persona mandó por el chat (la misma lectura y validación que el bot).
 * Guarda lo que es válido y devuelve, por dato, lo que no se pudo leer. Sirve cuando el bot no alcanzó a registrarla.
 */
export async function cargarListaTramite(
  conversationId: string,
  texto: string,
): Promise<{ ok: true; datos: DatosTramite; errores: string[] } | { ok: false; error: string }> {
  const me = await requirePermission("bandeja");
  const fail = { ok: false as const, error: "No se pudieron cargar los datos." };
  if (!UUID.test(conversationId) || typeof texto !== "string" || !texto.trim() || texto.length > 5000) return fail;
  const b = await borradorDe(me, conversationId, { vacio: true });
  if (!b) return { ok: false, error: SIN_TRAMITE };
  const steps = asocStepsAdmin(b.channel);
  const leido = parseLista(texto, steps, steps);
  if (leido.reconocidos === 0) return { ok: false, error: "No se reconoció ningún dato. Pegá la lista con el formato «Rótulo: valor», un dato por línea." };
  const db = getTenantDb(me.tenantId);
  try {
    for (const campos of Object.values(leido.ok)) for (const [field, value] of Object.entries(campos ?? {})) await saveDraftField(db, conversationId, field, value);
  } catch {
    console.error("[bandeja] cargar lista del trámite falló");
    return fail;
  }
  const after = await borradorDe(me, conversationId, { vacio: true });
  if (!after) return fail;
  const nombres = new Map(describeDraft({}, b.channel).filas.map((f) => [f.paso, f.label]));
  const errores = Object.entries(leido.errores).map(([paso, msg]) => `${nombres.get(paso as BotStateId) ?? paso}: ${msg}`);
  return { ok: true, datos: describeDraft(after.data, after.channel), errores };
}

/**
 * "Retomar trámite": después de atender a mano, el bot sigue desde el primer dato que falta del borrador
 * («Bueno, retomando desde donde habíamos dejado…» + la pregunta pendiente). Devuelve la conversación al bot
 * y, si el lead seguía en handoff, lo pasa a en_seguimiento. `sent: false` = quedó listo pero no se pudo escribir
 * (ventana de 24 h vencida o falla del canal): sigue cuando la persona escriba. No se registran textos ni teléfonos.
 */
export async function retomarTramite(conversationId: string): Promise<Result & { sent?: boolean }> {
  const me = await requirePermission("bandeja");
  const failed = { ok: false, error: "No se pudo retomar el trámite." };
  if (!UUID.test(conversationId)) return failed;
  const db = getTenantDb(me.tenantId);

  const { data: conv, error: readErr } = await db
    .from("conversations")
    .select("id, channel, external_id, lead_id, last_inbound_at")
    .eq("id", conversationId)
    .or(TAKEN_FILTER)
    .maybeSingle();
  const c = conv as { id: string; channel: string; external_id: string; lead_id: string | null; last_inbound_at: string | null } | null;
  if (readErr || !c || (c.channel !== "whatsapp" && c.channel !== "instagram")) return failed;

  const { data: row, error: draftErr } = await db.from("asociacion_borradores").select("data,used_at").eq("conversation_id", conversationId).maybeSingle();
  if (draftErr) return failed;
  const draft = row as { data: Record<string, string> | null; used_at: string | null } | null;
  if (!draft || draft.used_at || !hasDraftData(draft.data)) return { ok: false, error: SIN_TRAMITE };

  const nowIso = new Date().toISOString();
  const resume = buildResume(draft.data ?? {}, c.channel, nowIso);

  // Conversación de vuelta al bot en el paso pendiente (misma guardia, por si cambió en el medio).
  const { data: claimed, error } = await db
    .from("conversations")
    .update({
      handled_by: "bot",
      bot_active: true,
      assigned_to: null,
      bot_state: resume.session,
      bot_waiting_since: nowIso,
      bot_nudged_at: null,
    })
    .eq("id", conversationId)
    .or(TAKEN_FILTER)
    .select("id");
  if (error || !claimed || claimed.length === 0) return failed;

  // Lead: deja de figurar como "Requiere atención". Best-effort: el trámite ya quedó retomado.
  if (c.lead_id) {
    const { data: moved, error: leadErr } = await db
      .from("leads")
      .update({ status: "en_seguimiento" })
      .eq("id", c.lead_id)
      .eq("status", "handoff")
      .select("id");
    if (leadErr) console.error("[bandeja] retomar trámite: no se pudo actualizar el lead");
    else if (moved && moved.length > 0) {
      const { error: evErr } = await db.from("lead_events").insert({
        lead_id: c.lead_id,
        actor_id: me.id,
        kind: "status",
        data: { from: "handoff", to: "en_seguimiento" },
      });
      if (evErr) console.error("[bandeja] retomar trámite: lead_events insert falló");
    }
  }

  // Escribirle ya, si la ventana del canal sigue abierta (si no, el bot sigue cuando la persona escriba).
  let sent = false;
  const last = c.last_inbound_at ? Date.parse(c.last_inbound_at) : NaN;
  if (Number.isFinite(last) && Date.now() - last <= VENTANA_MS) {
    sent = true;
    for (const m of resume.messages) {
      try {
        const res = await sendMessageForTenant(me.tenantId, c.channel as "whatsapp" | "instagram", c.external_id, m);
        if (!res.ok) {
          console.error("[bandeja] retomar trámite: no se pudo enviar");
          sent = false;
          break;
        }
        await recordOutbound(me.tenantId, { conversationId, text: renderPlainText(m), messageExternalId: res.messageId ?? null });
      } catch {
        console.error("[bandeja] retomar trámite: no se pudo enviar");
        sent = false;
        break;
      }
    }
  }

  revalidatePath("/admin/leads");
  return { ok: true, sent };
}

type ConvDevolver = { id: string; channel: string; external_id: string; lead_id: string | null; last_inbound_at: string | null; bot_state: string | null };

/** Conversación tomada por una persona + su borrador (si no se usó) y el plan de cómo seguiría el bot. */
async function leerPlanDevolucion(me: { tenantId: string }, conversationId: string) {
  const db = getTenantDb(me.tenantId);
  const { data: conv, error } = await db
    .from("conversations")
    .select("id, channel, external_id, lead_id, last_inbound_at, bot_state")
    .eq("id", conversationId)
    .or(TAKEN_FILTER)
    .maybeSingle();
  const c = conv as ConvDevolver | null;
  if (error || !c) return null;
  const { data: row } = await db.from("asociacion_borradores").select("data,used_at").eq("conversation_id", conversationId).maybeSingle();
  const d = row as { data: Record<string, string> | null; used_at: string | null } | null;
  const draft = d && !d.used_at ? d.data : null;
  const plan = planDevolucion({ bot: parseBotState(c.bot_state), draft, channel: c.channel, lastInboundAt: c.last_inbound_at, now: new Date() });
  return { db, c, plan };
}

/** Qué hará el bot si se le devuelve el chat con «Continuar» (texto de la vista previa del botón). No escribe nada. */
export async function previewDevolverAlBot(conversationId: string): Promise<{ ok: true; descripcion: string } | { ok: false }> {
  const me = await requirePermission("bandeja");
  if (!UUID.test(conversationId)) return { ok: false };
  const r = await leerPlanDevolucion(me, conversationId);
  return r ? { ok: true, descripcion: r.plan.descripcion } : { ok: false };
}

/**
 * «Devolver al bot». `continuar`: el bot sigue desde el paso en que había quedado antes de la intervención humana
 * (cruzado con el borrador) y habla primero solo si hay una pregunta real pendiente y la ventana del canal sigue abierta.
 * `reiniciar`: el bot empieza de cero (el próximo mensaje recibe la bienvenida). Un lead en handoff pasa a en_seguimiento.
 * `sent: false` = quedó devuelto pero no se escribió (sin pregunta pendiente, ventana vencida o falla del canal).
 */
export async function devolverAlBot(conversationId: string, modo: "continuar" | "reiniciar"): Promise<Result & { sent?: boolean }> {
  if (modo === "reiniciar") return closeConversation(conversationId);
  const me = await requirePermission("bandeja");
  const failed = { ok: false, error: "No se pudo devolver el chat al bot." };
  if (!UUID.test(conversationId)) return failed;
  const r = await leerPlanDevolucion(me, conversationId);
  if (!r || (r.c.channel !== "whatsapp" && r.c.channel !== "instagram")) return failed;
  const { db, c, plan } = r;
  const nowIso = new Date().toISOString();

  // Conversación de vuelta al bot en el paso calculado (misma guardia, por si otra persona ya la devolvió).
  const { data: claimed, error } = await db
    .from("conversations")
    .update({ handled_by: "bot", bot_active: true, assigned_to: null, bot_state: JSON.stringify(plan.session), bot_waiting_since: nowIso, bot_nudged_at: null })
    .eq("id", conversationId)
    .or(TAKEN_FILTER)
    .select("id");
  if (error || !claimed || claimed.length === 0) return failed;

  // Lead: deja de figurar como «Requiere atención». Best-effort: el chat ya quedó devuelto.
  if (c.lead_id) {
    const { data: moved, error: leadErr } = await db.from("leads").update({ status: "en_seguimiento" }).eq("id", c.lead_id).eq("status", "handoff").select("id");
    if (leadErr) console.error("[bandeja] devolver al bot: no se pudo actualizar el lead");
    else if (moved && moved.length > 0) {
      const { error: evErr } = await db.from("lead_events").insert({ lead_id: c.lead_id, actor_id: me.id, kind: "status", data: { from: "handoff", to: "en_seguimiento" } });
      if (evErr) console.error("[bandeja] devolver al bot: lead_events insert falló");
    }
  }

  let sent = false;
  if (plan.habla) {
    sent = true;
    for (const m of plan.messages) {
      try {
        const res = await sendMessageForTenant(me.tenantId, c.channel as "whatsapp" | "instagram", c.external_id, m);
        if (!res.ok) {
          console.error("[bandeja] devolver al bot: no se pudo enviar");
          sent = false;
          break;
        }
        await recordOutbound(me.tenantId, { conversationId, text: renderPlainText(m), messageExternalId: res.messageId ?? null });
      } catch {
        console.error("[bandeja] devolver al bot: no se pudo enviar");
        sent = false;
        break;
      }
    }
  }

  revalidatePath("/admin/leads");
  return { ok: true, sent };
}

/**
 * "Eliminar chat": borra la conversación (los mensajes y el borrador de asociación caen
 * por cascade). Solo admin. Leads, contactos y socios NO se borran. Sin policy de DELETE para
 * authenticated: va por getTenantDb (acotado a la ONG de la sesión) tras validar el rol.
 */
export async function deleteConversation(conversationId: string): Promise<Result> {
  // Solo admin, igual que deleteLead.
  const me = await requirePermission("eliminar");
  if (!UUID.test(conversationId)) return { ok: false, error: "No se pudo eliminar el chat." };
  const { data, error } = await getTenantDb(me.tenantId)
    .from("conversations")
    .delete()
    .eq("id", conversationId)
    .select("id");
  if (error) console.error("[bandeja] eliminar chat falló");
  if (error || !data || data.length === 0) return { ok: false, error: "No se pudo eliminar el chat." };
  // Sin revalidatePath: refrescaría la Bandeja al instante y cortaría la animación de salida;
  // el cliente hace router.refresh() cuando termina.
  return { ok: true };
}

export type DeleteChatInfo =
  | { ok: true; pendingSigningLink: boolean }
  | { ok: false; error: string };

/**
 * Para el diálogo "Eliminar chat": ¿la persona tiene un link de firma vigente (borrador con
 * token emitido, sin usar y sin vencer)? Solo admin, igual que deleteConversation. Devuelve
 * solo un booleano: nunca el token ni datos del borrador.
 */
export async function getDeleteChatInfo(conversationId: string): Promise<DeleteChatInfo> {
  const me = await requirePermission("eliminar");
  const failed = { ok: false as const, error: "No se pudo cargar la información." };
  if (!UUID.test(conversationId)) return failed;
  // asociacion_borradores no tiene policies: va por getTenantDb (acotado a la ONG), tras validar el rol.
  const { data, error } = await getTenantDb(me.tenantId)
    .from("asociacion_borradores")
    .select("id")
    .eq("conversation_id", conversationId)
    .not("token_hash", "is", null)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .limit(1);
  if (error) {
    console.error("[bandeja] info para eliminar chat falló");
    return failed;
  }
  return { ok: true, pendingSigningLink: (data ?? []).length > 0 };
}

export type PerfilContacto = {
  nombre: string | null;
  canal: string;
  handle: string | null;
  telefono: string | null;
  email: string | null;
  estado: string | null;
  djFirmada: boolean;
  leadId: string | null;
};

/** Perfil de la persona que escribe: lo que se sabe de ella (teléfono, mail, nombre, estado). Solo lectura, sin datos de salud. */
export async function getPerfilContacto(conversationId: string): Promise<{ ok: true; perfil: PerfilContacto } | { ok: false }> {
  const me = await requirePermission("bandeja");
  if (!UUID.test(conversationId)) return { ok: false };
  const db = getTenantDb(me.tenantId);
  const { data: conv } = await db
    .from("conversations")
    .select("id,channel,external_id,contact_name,contact_handle,lead_id")
    .eq("id", conversationId)
    .maybeSingle();
  const c = conv as { id: string; channel: string; external_id: string; contact_name: string | null; contact_handle: string | null; lead_id: string | null } | null;
  if (!c) return { ok: false };
  const { data: lead } = c.lead_id
    ? await db.from("leads").select("status,dj_firmada_at,contacts(display_name,phone,email)").eq("id", c.lead_id).maybeSingle()
    : { data: null };
  const l = lead as { status: string | null; dj_firmada_at: string | null; contacts: { display_name: string | null; phone: string | null; email: string | null } | null } | null;
  const { data: draft } = await db.from("asociacion_borradores").select("data").eq("conversation_id", conversationId).maybeSingle();
  const d = (draft as { data: Record<string, string> | null } | null)?.data ?? {};
  const nombreBot = [d.nombre, d.apellido].map((x) => x?.trim()).filter(Boolean).join(" ");
  return {
    ok: true,
    perfil: {
      nombre: nombreBot || c.contact_name || l?.contacts?.display_name || null,
      canal: c.channel,
      handle: c.contact_handle,
      telefono: d.telefono?.trim() || l?.contacts?.phone || (c.channel === "whatsapp" ? `+${c.external_id}` : null),
      email: d.email?.trim() || l?.contacts?.email || null,
      estado: l?.status ?? null,
      djFirmada: !!l?.dj_firmada_at,
      leadId: c.lead_id,
    },
  };
}
