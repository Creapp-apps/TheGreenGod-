"use server";

import { revalidatePath } from "next/cache";
import { getTenantDb } from "@/lib/tenant/db";
import { sendTextForTenant } from "@/lib/meta/send-for-tenant";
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export async function getConversationMessages(
  conversationId: string,
): Promise<Message[]> {
  const me = await requirePermission("bandeja");
  if (!isUuid(conversationId)) return [];
  // getTenantDb acota la lectura a la ONG de la sesión: una conversación ajena devuelve vacío.
  const { data } = await getTenantDb(me.tenantId)
    .from("messages")
    .select("id,direction,text,media_url,media_type,status,created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  return (data ?? []) as Message[];
}

export async function markConversationRead(
  conversationId: string,
): Promise<void> {
  const me = await requirePermission("bandeja");
  if (!isUuid(conversationId)) return;
  await getTenantDb(me.tenantId)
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

  const me = await requirePermission("bandeja");
  if (!isUuid(conversationId)) return { ok: false, error: "no_encontrado" };

  const admin = getTenantDb(me.tenantId);
  // Conversación de OTRA ONG (o inexistente): no_encontrado y no se manda nada a Meta.
  const { data: conv } = await admin
    .from("conversations")
    .select("id, channel, external_id, last_inbound_at")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv) return { ok: false, error: "no_encontrado" };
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

  const sent = await sendTextForTenant(me.tenantId, conv.channel as Channel, conv.external_id, body);
  if (!sent.ok) {
    if (sent.error === "integration_missing") return { ok: false, error: "Esta organización no tiene Meta conectado. Conectalo en Ajustes → Integraciones." };
    if (sent.error === "limit_reached") return { ok: false, error: "Se alcanzó el tope mensual de mensajes de tu plan." };
    return { ok: false, error: friendlySendError(sent.error) };
  }

  // El mensaje ya salió: un fallo al registrarlo no debe tirar la acción.
  try {
    await recordOutbound(me.tenantId, {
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
  const me = await requirePermission("bandeja");
  if (!isUuid(conversationId) || !isUuid(userId)) return;
  const db = getTenantDb(me.tenantId);
  // Solo se asigna a quien opera la bandeja EN ESTA ONG (no a Médicos, Tesorería, Pacientes, inexistentes ni
  // usuarios de otra ONG: getTenantDb acota el perfil a la ONG de la sesión).
  const { data: target } = await db.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (!target || !can(normalizeRole((target as { role: string }).role), "bandeja")) return;
  await db.from("conversations").update({ assigned_to: userId }).eq("id", conversationId);
  revalidatePath("/admin/leads");
}
