import type { MetaCreds } from "@/lib/integrations/meta";
import type { Channel } from "./types";
import { renderPlainText, type OutMessage } from "../bot/out-message";
import { buildWhatsAppPayload } from "./whatsapp-payload";

export const GRAPH_VERSION = "v21.0";
export const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

export type SendResult = { ok: boolean; messageId?: string; error?: string; status?: number; graphCode?: number };

async function graph(
  creds: MetaCreds,
  path: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<SendResult> {
  if (!creds.graphToken) return { ok: false, error: "Falta el token de Meta" };
  const res = await fetch(`${GRAPH_BASE}/${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${creds.graphToken}`,
    },
    body: JSON.stringify(body),
    signal,
  });
  const json = (await res.json().catch(() => ({}))) as {
    messages?: { id: string }[];
    message_id?: string;
    error?: { message?: string; code?: number };
  };
  if (!res.ok) {
    const code = json.error?.code;
    // Solo status y código numérico de Graph: el cuerpo no se guarda.
    return {
      ok: false,
      error: json.error?.message ?? `HTTP ${res.status}`,
      status: res.status,
      ...(typeof code === "number" ? { graphCode: code } : {}),
    };
  }
  const messageId = json.messages?.[0]?.id ?? json.message_id;
  return { ok: true, messageId };
}

// Argentina: el webhook entrega móviles como 549XXXXXXXXXX, pero Meta valida
// (lista de destinatarios de prueba, y hoy también el envío) contra 54XXXXXXXXXX.
// Sacamos el 9 para no recibir (#131030) "not in allowed list".
export function normalizeWaRecipient(waId: string): string {
  const d = waId.replace(/\D/g, "");
  return /^549\d{10}$/.test(d) ? `54${d.slice(3)}` : d;
}

// Enviar texto por el canal correspondiente.
// OJO WhatsApp: fuera de la ventana de 24h, Meta rechaza el texto libre
// (hay que usar una plantilla aprobada). Eso se maneja en la capa de UI.
export async function sendText(
  creds: MetaCreds,
  channel: Channel,
  recipientExternalId: string,
  text: string,
  signal?: AbortSignal,
): Promise<SendResult> {
  if (channel === "whatsapp") {
    if (!creds.phoneNumberId) {
      return { ok: false, error: "Falta el número de WhatsApp de la integración" };
    }
    return graph(creds, `${creds.phoneNumberId}/messages`, {
      messaging_product: "whatsapp",
      to: normalizeWaRecipient(recipientExternalId),
      type: "text",
      text: { body: text },
    }, signal);
  }

  if (channel === "instagram") {
    if (!creds.igUserId) return { ok: false, error: "Falta la cuenta de Instagram de la integración" };
    return graph(creds, `${creds.igUserId}/messages`, {
      recipient: { id: recipientExternalId },
      message: { text },
    }, signal);
  }

  // messenger (Página FB)
  return graph(creds, `me/messages`, {
    recipient: { id: recipientExternalId },
    messaging_type: "RESPONSE",
    message: { text },
  }, signal);
}

/**
 * Plantilla de WhatsApp (aprobada en Meta): única forma de escribir a alguien fuera de la ventana de 24 h.
 * Los parámetros van sin saltos de línea ni tabulaciones (Meta los rechaza).
 */
export async function sendWhatsAppTemplate(
  creds: MetaCreds,
  recipientExternalId: string,
  /** `codeButton`: plantilla de autenticación (botón «Copiar código»): Meta exige repetir el código en el botón. */
  template: { name: string; language: string; params: string[]; codeButton?: boolean },
  signal?: AbortSignal,
): Promise<SendResult> {
  if (!creds.phoneNumberId) return { ok: false, error: "Falta el número de WhatsApp de la integración" };
  const clean = (v: string) => v.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 120) || "-";
  return graph(creds, `${creds.phoneNumberId}/messages`, {
    messaging_product: "whatsapp",
    to: normalizeWaRecipient(recipientExternalId),
    type: "template",
    template: {
      name: template.name,
      language: { code: template.language },
      ...(template.params.length
        ? {
            components: [
              { type: "body", parameters: template.params.map((t) => ({ type: "text", text: clean(t) })) },
              ...(template.codeButton ? [{ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: clean(template.params[0]) }] }] : []),
            ],
          }
        : {}),
    },
  }, signal);
}

// Envía un mensaje estructurado. WhatsApp: interactivo, con reintento a texto
// plano si Graph lo rechaza. Otros canales: texto plano.
export async function sendMessage(
  creds: MetaCreds,
  channel: Channel,
  recipientExternalId: string,
  m: OutMessage,
  signal?: AbortSignal,
): Promise<SendResult> {
  if (channel !== "whatsapp") {
    return sendText(creds, channel, recipientExternalId, renderPlainText(m), signal);
  }
  if (!creds.phoneNumberId) {
    return { ok: false, error: "Falta el número de WhatsApp de la integración" };
  }
  const path = `${creds.phoneNumberId}/messages`;
  const to = normalizeWaRecipient(recipientExternalId);
  try {
    try {
      const res = await graph(creds, path, buildWhatsAppPayload(to, m), signal);
      if (res.ok) return res;
    } catch {
      // payload interactivo inválido: caemos a texto plano
    }
    return await graph(
      creds,
      path,
      buildWhatsAppPayload(to, { body: renderPlainText(m) }),
      signal,
    );
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Reacciones que ofrece la bandeja. En Instagram el corazón es el nombre `love`; el resto se manda como emoji. */
export const REACTIONS = ["❤️", "👍"] as const;
export type Reaction = (typeof REACTIONS)[number];

// Reacciona (emoji) o quita la reacción (emoji null) a un mensaje que la persona nos mandó.
// WhatsApp: solo dentro de las 24 h. Messenger ya no se usa.
export async function sendReaction(
  creds: MetaCreds,
  channel: Channel,
  recipientExternalId: string,
  targetMessageId: string,
  emoji: Reaction | null,
  signal?: AbortSignal,
): Promise<SendResult> {
  if (channel === "whatsapp") {
    if (!creds.phoneNumberId) return { ok: false, error: "Falta el número de WhatsApp de la integración" };
    return graph(creds, `${creds.phoneNumberId}/messages`, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: normalizeWaRecipient(recipientExternalId),
      type: "reaction",
      // emoji vacío = quitar la reacción
      reaction: { message_id: targetMessageId, emoji: emoji ?? "" },
    }, signal);
  }
  if (channel === "instagram") {
    if (!creds.igUserId) return { ok: false, error: "Falta la cuenta de Instagram de la integración" };
    return graph(creds, `${creds.igUserId}/messages`, {
      recipient: { id: recipientExternalId },
      sender_action: emoji ? "react" : "unreact",
      payload: emoji ? { message_id: targetMessageId, reaction: emoji === "❤️" ? "love" : emoji } : { message_id: targetMessageId },
    }, signal);
  }
  return { ok: false, error: "Canal no soportado." };
}
