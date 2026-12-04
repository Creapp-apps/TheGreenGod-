"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { closedConversationPatch } from "@/lib/inbox/close-chat";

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
