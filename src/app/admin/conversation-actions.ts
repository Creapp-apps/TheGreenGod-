"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/roles";
import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { closedConversationPatch } from "@/lib/inbox/close-chat";

type Result = { ok: boolean; error?: string };

/**
 * "Cerrar chat": devuelve la conversación al bot (sesión nueva, sin asignar) y, si el lead
 * estaba en handoff, lo pasa a en_seguimiento para que deje de figurar como "Requiere atención".
 * No inserta mensajes. No se registran textos ni teléfonos.
 */
export async function closeConversation(conversationId: string): Promise<Result> {
  const me = await requireRole("agente");
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("conversations")
    .update(closedConversationPatch(new Date().toISOString()))
    .eq("id", conversationId)
    // Solo chats tomados por una persona: nunca se "cierra" uno que ya atiende el bot.
    .or("handled_by.eq.human,bot_active.eq.false")
    .select("id, lead_id");
  // RLS que bloquea, chat inexistente o atendido por el bot: 0 filas sin error.
  if (error || !data || data.length === 0) return { ok: false, error: "No se pudo cerrar el chat." };

  const leadId = (data[0] as { lead_id: string | null }).lead_id;
  if (leadId) {
    // Solo se toca el lead si sigue en handoff; cualquier otro estado queda igual.
    const { data: moved, error: leadErr } = await supabase
      .from("leads")
      .update({ status: "en_seguimiento" })
      .eq("id", leadId)
      .eq("status", "handoff")
      .select("id");
    if (leadErr) {
      console.error("[bandeja] cerrar chat: no se pudo actualizar el lead");
    } else if (moved && moved.length > 0) {
      // Auditoría best-effort, igual que setLeadStatus.
      const { error: evErr } = await supabase.from("lead_events").insert({
        lead_id: leadId,
        actor_id: me.id,
        kind: "status",
        data: { from: "handoff", to: "en_seguimiento" },
      });
      if (evErr) console.error("[bandeja] cerrar chat: lead_events insert falló");
    }
  }

  revalidatePath("/admin/leads");
  return { ok: true };
}

/**
 * "Eliminar chat": borra la conversación (los mensajes y el borrador de asociación caen
 * por cascade). Solo admin. Leads, contactos y socios NO se borran. Sin policy de DELETE para
 * authenticated: va por service_role tras validar el rol.
 */
export async function deleteConversation(conversationId: string): Promise<Result> {
  // Solo admin, igual que deleteLead.
  await requireRole("admin");
  if (!conversationId) return { ok: false, error: "No se pudo eliminar el chat." };
  const { data, error } = await createAdminClient()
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
