"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendText } from "@/lib/meta/send";
import { recordOutbound } from "@/lib/meta/inbox";
import { requirePermission } from "@/lib/auth/roles";
import { can, normalizeRole } from "@/lib/auth/permissions";
import { CHANNELS, type Channel } from "@/lib/meta/types";
import { friendlySendError, withSignature } from "@/lib/inbox/signature";

export type Message = {
  id: string;
  direction: "in" | "out";
  text: string | null;
  media_url: string | null;
  media_type: string | null;
  status: string | null;
  created_at: string;
};

const WHATSAPP_WINDOW_MS = 24 * 60 * 60 * 1000;

async function getUser() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

export async function getConversationMessages(
  conversationId: string,
): Promise<Message[]> {
  await requirePermission("bandeja");
  const { supabase, user } = await getUser();
  if (!user) return [];
  const { data } = await supabase
    .from("messages")
    .select("id,direction,text,media_url,media_type,status,created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  return (data ?? []) as Message[];
}

export async function markConversationRead(
  conversationId: string,
): Promise<void> {
  await requirePermission("bandeja");
  const { supabase, user } = await getUser();
  if (!user) return;
  await supabase
    .from("conversations")
    .update({ unread: 0 })
    .eq("id", conversationId);
  revalidatePath("/admin/leads");
}

export async function sendReply(
  conversationId: string,
  text: string,
  signer?: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!text.trim()) return { ok: false, error: "Escribí un mensaje." };

  const body = withSignature(signer, text.trim());

  await requirePermission("bandeja");
  const { user } = await getUser();
  if (!user) return { ok: false, error: "No autenticado." };

  const admin = createAdminClient();
  const { data: conv } = await admin
    .from("conversations")
    .select("id, channel, external_id, last_inbound_at")
    .eq("id", conversationId)
    .single();
  if (!conv) return { ok: false, error: "Conversación inexistente." };
  if (!CHANNELS.includes(conv.channel as Channel)) {
    return { ok: false, error: "Canal no soportado." };
  }

  // WhatsApp: fuera de las 24 h del último mensaje entrante, Meta rechaza
  // texto libre (hace falta plantilla). No se llama a sendText.
  if (conv.channel === "whatsapp") {
    const last = conv.last_inbound_at
      ? new Date(conv.last_inbound_at).getTime()
      : NaN;
    // Fail-safe: fecha nula o inválida cuenta como ventana vencida.
    if (!(Date.now() - last <= WHATSAPP_WINDOW_MS)) {
      return { ok: false, error: "ventana_24h" };
    }
  }

  // El humano toma la conversación ANTES de enviar: así el bot nunca
  // responde sobre un mensaje humano. Si luego sendText falla, el bot queda apagado.
  const { error: takeErr } = await admin
    .from("conversations")
    .update({ handled_by: "human", bot_active: false })
    .eq("id", conversationId);
  if (takeErr) return { ok: false, error: "No se pudo tomar la conversación." };

  const sent = await sendText(conv.channel as Channel, conv.external_id, body);
  if (!sent.ok) return { ok: false, error: friendlySendError(sent.error) };

  // El mensaje ya salió: un fallo al registrarlo no debe tirar la acción.
  try {
    await recordOutbound({
      conversationId,
      text: body,
      messageExternalId: sent.messageId ?? null,
    });
  } catch (e) {
    console.error("recordOutbound falló", e);
  }

  revalidatePath("/admin/leads");
  return { ok: true };
}

export async function assignConversation(
  conversationId: string,
  userId: string,
): Promise<void> {
  await requirePermission("bandeja");
  const { supabase } = await getUser();
  // Solo se asigna a quien opera la bandeja (no a Médicos, Tesorería, Pacientes ni inexistentes).
  const { data: target } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (!can(normalizeRole((target as { role: string } | null)?.role), "bandeja")) return;
  await supabase
    .from("conversations")
    .update({ assigned_to: userId })
    .eq("id", conversationId);
  revalidatePath("/admin/leads");
}
