import { recordInbound } from "./inbox";
import { fetchIgProfile } from "./ig-profile";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseWhatsAppMessage } from "./whatsapp-inbound";
import { maybeRunBot } from "@/lib/bot/runner";
import type { Channel } from "./types";

// Parsers de los payloads de webhook de Meta.
// NOTA: las formas exactas conviene confirmarlas contra la doc de Meta al
// integrar (Meta cambia nombres/campos). Esto cubre el caso de texto + media.

/* eslint-disable @typescript-eslint/no-explicit-any */

// Persiste el inbound y, SOLO si es nuevo (no duplicado de Meta), corre el bot.
// El bot es best-effort: un error nunca rompe la respuesta 200 del webhook.
async function ingest(msg: Parameters<typeof recordInbound>[0]): Promise<void> {
  const isNew = await recordInbound(msg);
  if (!isNew) return;
  try {
    await maybeRunBot(msg.channel, msg.externalId, msg.text ?? null, msg.interactiveId ?? null, msg.messageExternalId ?? null);
  } catch (e) {
    console.error("[bot] error en runner", e);
  }
}

export async function handleEvent(payload: any): Promise<void> {
  const object = payload?.object;
  if (object === "whatsapp_business_account") return handleWhatsApp(payload);
  if (object === "instagram") return handleMessaging(payload, "instagram");
  // Messenger ya no se usa: se ignora a propósito.
  // otros objects (p. ej. suscripciones de campos no-mensajería) se ignoran.
}

// Instagram + Messenger comparten el array entry[].messaging[].
async function handleMessaging(payload: any, channel: Channel): Promise<void> {
  for (const entry of payload.entry ?? []) {
    for (const ev of entry.messaging ?? []) {
      const m = ev.message;
      if (!m || m.is_echo) continue; // ignorar nuestros propios ecos
      const senderId = ev.sender?.id;
      if (!senderId) continue;

      const att = m.attachments?.[0];
      const at = ev.timestamp ? new Date(Number(ev.timestamp)) : new Date();

      let profile: Awaited<ReturnType<typeof fetchIgProfile>> = null;
      if (channel === "instagram") {
        // Solo si todavía no tenemos el @usuario de este contacto (1 consulta a Meta por contacto).
        const { data: known } = await createAdminClient()
          .from("conversations")
          .select("contact_handle")
          .eq("channel", channel)
          .eq("external_id", String(senderId))
          .maybeSingle();
        if (!known?.contact_handle) profile = await fetchIgProfile(String(senderId));
      }

      await ingest({
        channel,
        externalId: String(senderId),
        contactName: profile?.name ?? null,
        contactHandle: profile?.username ?? null,
        messageExternalId: m.mid ?? null,
        text: m.text ?? null,
        mediaUrl: att?.payload?.url ?? null,
        mediaType: att?.type ?? null,
        at,
      });
    }
  }
}

async function handleWhatsApp(payload: any): Promise<void> {
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "messages") continue;
      const value = change.value ?? {};
      // Mapa wa_id -> nombre de perfil.
      const names: Record<string, string> = {};
      for (const c of value.contacts ?? []) {
        if (c.wa_id) names[c.wa_id] = c.profile?.name ?? "";
      }
      // Solo mensajes entrantes; los statuses (delivered/read) se ignoran acá.
      for (const msg of value.messages ?? []) {
        const from = msg.from;
        if (!from) continue;
        const at = msg.timestamp
          ? new Date(Number(msg.timestamp) * 1000)
          : new Date();

        const { text, interactiveId, mediaType } = parseWhatsAppMessage(msg);

        await ingest({
          channel: "whatsapp",
          externalId: String(from),
          contactName: names[from] || null,
          contactHandle: String(from),
          messageExternalId: msg.id ?? null,
          text,
          mediaType,
          interactiveId,
          at,
        });
      }
    }
  }
}
