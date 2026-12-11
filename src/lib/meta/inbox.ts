import { getTenantDb } from "@/lib/tenant/db";
import { notifyPush } from "@/lib/push/send";
import type { Channel } from "./types";

export type InboundMessage = {
  channel: Channel;
  externalId: string; // id del contacto en el canal
  contactName?: string | null;
  contactHandle?: string | null;
  messageExternalId?: string | null; // id del mensaje (idempotencia)
  text?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
  interactiveId?: string | null; // id de botón/lista tocado (WhatsApp)
  at?: Date;
};

// Guarda un mensaje entrante: upsert de la conversación (sin vista previa ni
// marcas) + insert del mensaje + actualización de la conversación si es nuevo.
// Idempotente por messages.external_id. Todo va por getTenantDb(tenantId): la ONG la resuelve el webhook
// (resolveInboundTenant), nunca el texto del mensaje.
// Devuelve true si el mensaje es NUEVO, false si era un duplicado ignorado
// (el bot solo corre con mensajes nuevos).
export async function recordInbound(tenantId: string, msg: InboundMessage): Promise<boolean> {
  const admin = getTenantDb(tenantId);
  const at = msg.at ?? new Date();
  const preview = msg.text ?? (msg.mediaType ? `[${msg.mediaType}]` : "");

  const convFields = () => ({
    last_message_at: at.toISOString(),
    last_message_preview: preview.slice(0, 200),
    last_inbound_at: at.toISOString(),
  });

  const { data: conv, error: convErr } = await admin
    .from("conversations")
    .upsert(
      {
        channel: msg.channel,
        external_id: msg.externalId,
        // Solo si vienen: un mensaje sin nombre no debe borrar el que ya teníamos.
        ...(msg.contactName ? { contact_name: msg.contactName } : null),
        ...(msg.contactHandle ? { contact_handle: msg.contactHandle } : null),
      },
      // Unicidad por ONG (0028): getTenantDb completa tenant_id en la fila.
      { onConflict: "tenant_id,channel,external_id" },
    )
    .select("id, unread, last_inbound_at, handled_by, contact_name")
    .single();

  if (convErr || !conv) {
    throw new Error(`conversations upsert: ${convErr?.message ?? "sin data"}`);
  }

  const { data: inserted, error: msgErr } = await admin.from("messages").upsert(
    {
      conversation_id: conv.id,
      direction: "in",
      external_id: msg.messageExternalId ?? null,
      text: msg.text ?? null,
      media_url: msg.mediaUrl ?? null,
      media_type: msg.mediaType ?? null,
      created_at: at.toISOString(),
    },
    { onConflict: "tenant_id,external_id", ignoreDuplicates: true },
  ).select("id");
  if (msgErr) throw new Error(`messages insert: ${msgErr.message}`);
  // Con ignoreDuplicates (ON CONFLICT DO NOTHING) un duplicado no devuelve fila.
  const isNew = (inserted?.length ?? 0) > 0;
  if (!isNew) {
    // Si el mensaje ya estaba pero sin archivo (lo registró antes el respaldo por consulta, que no trae adjuntos) y ahora llega con él,
    // se completa. Solo rellena huecos: nunca pisa un archivo ya guardado.
    if (msg.mediaUrl && msg.messageExternalId) {
      await admin
        .from("messages")
        .update({ media_url: msg.mediaUrl, media_type: msg.mediaType ?? null })
        .eq("external_id", msg.messageExternalId)
        .is("media_url", null);
    }
    // Autorreparación: si la conversación quedó sin last_inbound_at (falló el
    // update de un mensaje nuevo), se completa. Si ya tiene marca, no se toca
    // nada (una reentrega no debe restaurar una vista previa redactada).
    if (conv.last_inbound_at == null) {
      await admin
        .from("conversations")
        .update(convFields())
        .eq("id", conv.id);
    }
    return false;
  }

  // Aviso push: primer mensaje de un contacto = conversación nueva; si no, solo cuando lo atiende una persona
  // (con el bot al frente cada mensaje sería ruido). Sin el texto del mensaje.
  const firstInbound = conv.last_inbound_at == null;
  if (firstInbound || conv.handled_by === "human") {
    const who = msg.contactName || conv.contact_name || msg.contactHandle || "Un contacto";
    const via = msg.channel === "instagram" ? "Instagram" : msg.channel === "whatsapp" ? "WhatsApp" : "Messenger";
    await notifyPush(
      tenantId,
      firstInbound ? "conversacion" : "mensaje",
      { title: firstInbound ? "Conversación nueva" : "Mensaje nuevo", body: `${who} escribió por ${via}.`, url: "/admin/leads", tag: `conv-${conv.id}` },
    );
  }

  // Solo un mensaje nuevo mueve la vista previa y las marcas de tiempo: una
  // reentrega de Meta no debe reescribirlas. unread +1 (no hay RPC; update
  // directo sobre el valor leído arriba).
  const patch = { ...convFields(), unread: (conv.unread ?? 0) + 1 };
  for (let attempt = 0; attempt < 2; attempt++) {
    const { error: updErr } = await admin
      .from("conversations")
      .update(patch)
      .eq("id", conv.id);
    if (!updErr) return true;
  }
  // Último recurso: al menos last_inbound_at (la ventana de 24 h del runner y del
  // compositor depende de esa marca). Si solo este update angosto funciona,
  // last_message_preview, last_message_at y unread quedan desactualizados para este
  // mensaje (costo aceptado de una doble falla; una reentrega no los repara porque
  // last_inbound_at ya no es null). Es monótono: un mensaje atrasado no retrocede la marca.
  const atIso = at.toISOString();
  for (let attempt = 0; attempt < 2; attempt++) {
    const { error: narrowErr } = await admin
      .from("conversations")
      .update({ last_inbound_at: atIso })
      .eq("id", conv.id)
      .or(`last_inbound_at.is.null,last_inbound_at.lt.${atIso}`);
    if (!narrowErr) return true;
  }
  // El mensaje ES nuevo: el bot debe correr aunque falle el update.
  console.error("[inbox] no se pudo actualizar la conversación");
  return true;
}

// Registra un mensaje saliente ya enviado (lo usa el envío desde el panel).
export async function recordOutbound(tenantId: string, params: {
  conversationId: string;
  text?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
  messageExternalId?: string | null;
  status?: string;
}): Promise<void> {
  const admin = getTenantDb(tenantId);
  // messages.conversation_id es una FK simple: se verifica que la conversación sea de ESTA ONG antes de escribir.
  const { data: conv } = await admin.from("conversations").select("id").eq("id", params.conversationId).maybeSingle();
  if (!conv) throw new Error("recordOutbound: conversación no encontrada");
  const at = new Date().toISOString();
  await admin.from("messages").insert({
    conversation_id: params.conversationId,
    direction: "out",
    external_id: params.messageExternalId ?? null,
    text: params.text ?? null,
    media_url: params.mediaUrl ?? null,
    media_type: params.mediaType ?? null,
    status: params.status ?? "sent",
    created_at: at,
  });
  await admin
    .from("conversations")
    .update({
      last_message_at: at,
      last_message_preview: (params.text ?? "").slice(0, 200),
    })
    .eq("id", params.conversationId);
}

/**
 * La persona reaccionó (o quitó la reacción) a un mensaje nuestro: se guarda en ese mensaje, sin crear otro mensaje ni
 * correr el bot. `emoji` null = quitó la reacción. Si el mensaje no es de esta ONG, no pasa nada.
 */
export async function recordReaction(tenantId: string, targetMessageId: string, emoji: string | null): Promise<void> {
  if (!targetMessageId) return;
  await getTenantDb(tenantId)
    .from("messages")
    .update({ reaction_in: emoji ? emoji.slice(0, 16) : null })
    .eq("external_id", targetMessageId)
    .eq("direction", "out");
}
