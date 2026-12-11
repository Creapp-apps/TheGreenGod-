import { recordInbound, recordReaction } from "./inbox";
import { fetchIgProfile } from "./ig-profile";
import { getTenantDb } from "@/lib/tenant/db";
import { parseWhatsAppMessage } from "./whatsapp-inbound";
import { bumpUsage } from "@/lib/usage/usage";
import type { MetaCreds } from "@/lib/integrations/meta";
import { maybeRunBot } from "@/lib/bot/runner";
import type { Channel } from "./types";

// Parsers de los payloads de webhook de Meta.
// NOTA: las formas exactas conviene confirmarlas contra la doc de Meta al
// integrar (Meta cambia nombres/campos). Esto cubre el caso de texto + media.

/* eslint-disable @typescript-eslint/no-explicit-any */

// Persiste el inbound y, SOLO si es nuevo (no duplicado de Meta), corre el bot.
// El bot es best-effort: un error nunca rompe la respuesta 200 del webhook.
// Con `deferBot` (sondeo de Instagram) solo registra y devuelve qué correría el bot: el llamador lo corre una vez por conversación.
export type DeferredBot = {
  channel: Channel;
  externalId: string;
  text: string | null;
  interactiveId: string | null;
  messageExternalId: string | null;
};

export type HandleEventOpts = { deferBot?: boolean };

async function ingest(tenantId: string, msg: Parameters<typeof recordInbound>[1], opts?: HandleEventOpts): Promise<DeferredBot[]> {
  const isNew = await recordInbound(tenantId, msg);
  if (!isNew) return [];
  await bumpUsage(tenantId, "messages_in");
  if (opts?.deferBot) {
    return [
      {
        channel: msg.channel,
        externalId: msg.externalId,
        text: msg.text ?? null,
        interactiveId: msg.interactiveId ?? null,
        messageExternalId: msg.messageExternalId ?? null,
      },
    ];
  }
  try {
    await maybeRunBot(tenantId, msg.channel, msg.externalId, msg.text ?? null, msg.interactiveId ?? null, msg.messageExternalId ?? null);
  } catch (e) {
    console.error("[bot] error en runner", e);
  }
  return [];
}

// `tenantId` y `creds` los resuelve el llamador (la integración de la URL del webhook; el sondeo de Instagram usa la ONG de
// sus credenciales): nunca sale del contenido del payload.
export async function handleEvent(tenantId: string, creds: MetaCreds, payload: any, opts?: HandleEventOpts): Promise<DeferredBot[]> {
  const object = payload?.object;
  if (object === "whatsapp_business_account") return handleWhatsApp(tenantId, payload, opts);
  if (object === "instagram") return handleMessaging(tenantId, creds, payload, "instagram", opts);
  // Messenger ya no se usa: se ignora a propósito.
  // otros objects (p. ej. suscripciones de campos no-mensajería) se ignoran.
  return [];
}

// Nombres de reacción de Instagram cuando el evento no trae el emoji.
const IG_REACTION_EMOJI: Record<string, string> = { love: "❤️", like: "👍", haha: "😆", wow: "😮", sad: "😢", angry: "😡" };

// Instagram + Messenger comparten el array entry[].messaging[].
async function handleMessaging(tenantId: string, creds: MetaCreds, payload: any, channel: Channel, opts?: HandleEventOpts): Promise<DeferredBot[]> {
  const deferred: DeferredBot[] = [];
  for (const entry of payload.entry ?? []) {
    for (const ev of entry.messaging ?? []) {
      // Reacción de la persona a un mensaje nuestro: se anota en ese mensaje y no se trata como un mensaje nuevo.
      if (ev.reaction && !ev.message) {
        const r = ev.reaction;
        const emoji = r.action === "unreact" ? null : (r.emoji ?? IG_REACTION_EMOJI[r.reaction as string] ?? null);
        await recordReaction(tenantId, String(r.mid ?? ""), emoji);
        continue;
      }
      const m = ev.message;
      if (!m || m.is_echo) continue; // ignorar nuestros propios ecos
      const senderId = ev.sender?.id;
      if (!senderId) continue;

      const att = m.attachments?.[0];
      const at = ev.timestamp ? new Date(Number(ev.timestamp)) : new Date();

      let profile: Awaited<ReturnType<typeof fetchIgProfile>> = null;
      if (channel === "instagram") {
        // Solo si todavía no tenemos el @usuario de este contacto (1 consulta a Meta por contacto).
        const { data: known } = await getTenantDb(tenantId)
          .from("conversations")
          .select("contact_handle")
          .eq("channel", channel)
          .eq("external_id", String(senderId))
          .maybeSingle();
        if (!known?.contact_handle) profile = await fetchIgProfile(creds, String(senderId));
      }

      deferred.push(...(await ingest(tenantId, {
        channel,
        externalId: String(senderId),
        contactName: profile?.name ?? null,
        contactHandle: profile?.username ?? null,
        messageExternalId: m.mid ?? null,
        text: m.text ?? null,
        mediaUrl: att?.payload?.url ?? null,
        mediaType: att?.type ?? null,
        at,
      }, opts)));
    }
  }
  return deferred;
}

async function handleWhatsApp(tenantId: string, payload: any, opts?: HandleEventOpts): Promise<DeferredBot[]> {
  const deferred: DeferredBot[] = [];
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

        // Reacción de la persona a un mensaje nuestro: se anota en ese mensaje; no es un mensaje nuevo ni lo ve el bot.
        if (msg.type === "reaction") {
          await recordReaction(tenantId, String(msg.reaction?.message_id ?? ""), msg.reaction?.emoji || null);
          continue;
        }

        const { text, interactiveId, mediaType, mediaUrl } = parseWhatsAppMessage(msg);

        deferred.push(...(await ingest(tenantId, {
          channel: "whatsapp",
          externalId: String(from),
          contactName: names[from] || null,
          contactHandle: String(from),
          messageExternalId: msg.id ?? null,
          text,
          mediaType,
          mediaUrl,
          interactiveId,
          at,
        }, opts)));
      }
    }
  }
  return deferred;
}
