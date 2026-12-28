import type { MetaCreds } from "@/lib/integrations/meta";
import { GRAPH_BASE } from "./send";
import { handleEvent, type DeferredBot } from "./receive";
import { maybeRunBot } from "@/lib/bot/runner";
import { fetchIgProfile } from "./ig-profile";
import { getTenantDb } from "@/lib/tenant/db";

// Respaldo del webhook de Instagram: si Meta no empuja los mensajes, los traemos
// consultando la API de conversaciones. Cada mensaje se convierte al mismo payload
// que manda el webhook y entra por handleEvent (bandeja + bot); recordInbound
// deduplica por id, así que reprocesar la misma ventana es inocuo.

/** Solo mensajes de los últimos minutos: no rellenamos historial viejo. 30 min: aguanta una falla del cron sin perder mensajes
 *  (reprocesar la ventana es inocuo: recordInbound deduplica por id). */
export const POLL_WINDOW_MS = 30 * 60_000;
/** Conversaciones y mensajes por conversación que se piden a Meta en cada corrida. */
export const POLL_CONVERSATIONS = 30;
export const POLL_MESSAGES = 10;

export type IgApiMessage = {
  id: string;
  created_time: string;
  from?: { id?: string };
  message?: string;
  /** Adjuntos (fotos, audios, videos, archivos): sin pedirlos, Meta devuelve el mensaje vacío y se perdía el archivo. */
  attachments?: { data?: IgApiAttachment[] };
  /** Publicaciones/reels compartidos por chat: no vienen como adjunto sino en `shares`. */
  shares?: { data?: { link?: string; name?: string }[] };
  /** Menciones y respuestas a historias. */
  story?: { mention?: { link?: string; cdn_url?: string }; reply_to?: { link?: string; cdn_url?: string } };
  /** Mensaje que la API no puede mostrar (algunos stickers, notas, etc.). */
  is_unsupported?: boolean;
};

export type IgApiAttachment = {
  image_data?: { url?: string };
  video_data?: { url?: string };
  file_url?: string;
  audio_data?: { url?: string };
  mime_type?: string;
  name?: string;
};

/** Tipo y URL del primer adjunto de un mensaje del API de conversaciones (mismo formato que el webhook). */
export function pickAttachment(m: IgApiMessage): { type: string; payload?: { url: string } } {
  const a = m.attachments?.data?.[0];
  const image = a?.image_data?.url;
  const video = a?.video_data?.url;
  const file = a?.file_url ?? a?.audio_data?.url;
  if (a?.audio_data?.url) return { type: "audio", payload: { url: a.audio_data.url } };
  if (file && a?.mime_type?.startsWith("audio/")) return { type: "audio", payload: { url: file } };
  if (image) return { type: "image", payload: { url: image } };
  if (video) return { type: "video", payload: { url: video } };
  if (file) return { type: /\.(mp3|m4a|aac|ogg|wav)(\?|$)/i.test(file) ? "audio" : "file", payload: { url: file } };
  const story = m.story?.mention?.cdn_url ?? m.story?.reply_to?.cdn_url;
  if (story) return { type: /\.(mp4|mov)(\?|$)/i.test(story) ? "video" : "image", payload: { url: story } };
  return { type: "adjunto" };
}

/** "2026-12-02T00:00:10+0000" -> epoch ms (Date no siempre acepta el offset sin ':'). */
export function parseGraphTime(s: string): number {
  return new Date(s.replace(/([+-]\d{2})(\d{2})$/, "$1:$2")).getTime();
}

/** Mensajes entrantes (no nuestros) y recientes, del más viejo al más nuevo. Sin texto = adjunto (foto, audio, historia…). */
export function pickInbound(
  messages: IgApiMessage[],
  selfId: string,
  now: number,
): IgApiMessage[] {
  return messages
    .filter((m) => m.from?.id && m.from.id !== selfId)
    .filter((m) => {
      const t = parseGraphTime(m.created_time);
      return Number.isFinite(t) && now - t <= POLL_WINDOW_MS;
    })
    .sort((a, b) => parseGraphTime(a.created_time) - parseGraphTime(b.created_time));
}

/** Texto visible del mensaje: lo escrito, o el enlace de lo que compartió (una publicación no es un archivo), o el aviso de «no compatible». */
export function textOf(m: IgApiMessage): string | null {
  if (m.message) return m.message;
  const share = m.shares?.data?.[0]?.link;
  if (share) return `Compartió una publicación de Instagram: ${share}`;
  const hasFile = pickAttachment(m).payload?.url;
  if (m.is_unsupported && !hasFile) return "Mensaje que Instagram no deja ver desde acá: abrilo en la app de Instagram.";
  return null;
}

export function toWebhookPayload(selfId: string, m: IgApiMessage) {
  return {
    object: "instagram",
    entry: [
      {
        id: selfId,
        messaging: [
          {
            sender: { id: m.from!.id },
            recipient: { id: selfId },
            timestamp: parseGraphTime(m.created_time),
            // Sin texto: llega como adjunto genérico (la bandeja muestra «[adjunto]»), igual que un adjunto del webhook.
            message: textOf(m) ? { mid: m.id, text: textOf(m) } : { mid: m.id, attachments: [pickAttachment(m)] },
          },
        ],
      },
    ],
  };
}

type ConversationsResponse = {
  data?: { messages?: { data?: IgApiMessage[] } }[];
  error?: { message?: string; code?: number };
};

/** Pide el adjunto de UN mensaje (campos por defecto del borde). Devuelve null si Meta no lo da. Nunca lanza. */
async function fetchAttachmentDetail(creds: MetaCreds, messageId: string, signal?: AbortSignal): Promise<IgApiAttachment[] | null> {
  try {
    const u = new URL(`${GRAPH_BASE}/${messageId}`);
    u.searchParams.set("fields", "attachments");
    const r = await fetch(u, { headers: { Authorization: `Bearer ${creds.graphToken}` }, signal });
    const j = (await r.json().catch(() => ({}))) as { attachments?: { data?: Record<string, unknown>[] }; error?: { message?: string; code?: number } };
    if (!r.ok) {
      console.log(`[instagram-sync] detalle del adjunto rechazado: HTTP ${r.status} código ${j.error?.code ?? "?"}`);
      return null;
    }
    const first = j.attachments?.data?.[0];
    // Solo nombres de campos (nunca contenido) para saber cómo viene un audio.
    console.log(`[instagram-sync] detalle del adjunto: ${first ? Object.keys(first).join(",") : "vacío"}`);
    return (j.attachments?.data as IgApiAttachment[] | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Trae y procesa los mensajes recientes. Devuelve cuántos mensajes procesó. */
export async function pollInstagram(tenantId: string, creds: MetaCreds, now = Date.now(), signal?: AbortSignal): Promise<number> {
  const igUserId = creds.igUserId;
  if (!creds.graphToken || !igUserId) return 0;
  const url = new URL(`${GRAPH_BASE}/${igUserId}/conversations`);
  url.searchParams.set("platform", "instagram");
  url.searchParams.set("limit", String(POLL_CONVERSATIONS));
  const request = async (fields: string) => {
    url.searchParams.set("fields", `messages.limit(${POLL_MESSAGES}){${fields}}`);
    const r = await fetch(url, { headers: { Authorization: `Bearer ${creds.graphToken}` }, signal });
    return { res: r, json: (await r.json().catch(() => ({}))) as ConversationsResponse };
  };
  let { res, json } = await request("id,created_time,from,message,is_unsupported,shares{link,name},story{mention{link,cdn_url},reply_to{link,cdn_url}},attachments{image_data,video_data,file_url,name}");
  if (!res.ok) {
    // Si Meta rechaza algún campo, se baja de a un escalón (adjuntos, después solo texto) en vez de cortar todo el respaldo.
    console.error("[instagram-sync] pedido completo rechazado: se reintenta con adjuntos");
    ({ res, json } = await request("id,created_time,from,message,attachments{image_data,video_data,file_url,name}"));
  }
  if (!res.ok) {
    console.error("[instagram-sync] pedido con adjuntos rechazado: se reintenta solo con texto");
    ({ res, json } = await request("id,created_time,from,message"));
  }
  if (!res.ok) {
    // status y código de Graph viajan en el error para que el llamador distinga una falla de credencial de una transitoria
    const code = json.error?.code;
    throw Object.assign(new Error(json.error?.message ?? `HTTP ${res.status}`), { status: res.status, ...(typeof code === "number" ? { graphCode: code } : {}) });
  }

  const convs = json.data ?? [];
  const all = convs.flatMap((c) => c.messages?.data ?? []);
  const fresh = pickInbound(all, igUserId, now);
  // Fase 1: registrar TODO lo nuevo (sin bot). Fase 2: un solo run del bot por conversación, sobre el último mensaje,
  // sin espera (la ráfaga ya está guardada y coalesceBurst junta los textos). Así la persona recibe UNA respuesta.
  // Los audios (notas de voz) no vienen en la lista de conversaciones: se pide el mensaje solo, de a pocos por corrida.
  let detalles = 0;
  for (const m of fresh) {
    if (textOf(m) || pickAttachment(m).payload?.url || detalles >= 6) continue;
    detalles++;
    const d = await fetchAttachmentDetail(creds, m.id, signal);
    if (d) m.attachments = { data: d };
  }
  const deferred: DeferredBot[] = [];
  for (const m of fresh) {
    deferred.push(...(await handleEvent(tenantId, creds, toWebhookPayload(igUserId, m), { deferBot: true })));
  }
  // Diagnóstico sin datos de nadie: solo conteos, y solo si hubo algo (o si Meta devolvió el tope: puede haber más sin ver).
  const topeConversaciones = convs.length >= POLL_CONVERSATIONS;
  if (fresh.length > 0 || topeConversaciones) {
    const sinTexto = fresh.filter((m) => !m.message).length;
    // Adjuntos que siguen sin archivo ni texto: solo los NOMBRES de los campos que mandó Meta (nunca contenido), para saber qué es.
    for (const m of fresh.filter((x) => !textOf(x) && !pickAttachment(x).payload?.url)) {
      const a = m.attachments?.data?.[0];
      console.log(`[instagram-sync] adjunto sin archivo: campos=${Object.keys(m).join(",")} adjunto=${a ? Object.keys(a).join(",") : "ninguno"}`);
    }
    console.log(
      `[instagram-sync] conversaciones: ${convs.length}${topeConversaciones ? " (tope: puede haber más)" : ""}, mensajes: ${all.length}, entrantes en ventana: ${fresh.length}, nuevos: ${deferred.length}, sin texto: ${sinTexto}`,
    );
  }
  const lastByConv = new Map<string, DeferredBot>();
  const conAdjunto = new Set<string>(); // conversaciones con un adjunto que no tapa al texto: se reconoce en la respuesta
  // El último con texto pisa a los anteriores. Un adjunto (foto, sticker, «me gusta») que llega después NO tapa al texto: si
  // el bot corriera sobre el adjunto respondería «solo leo texto» y los datos escritos antes quedarían sin procesar.
  for (const d of deferred) {
    const key = `${d.channel}:${d.externalId}`;
    const prev = lastByConv.get(key);
    if (prev?.text?.trim() && !d.text?.trim() && !d.interactiveId) {
      conAdjunto.add(key);
      continue;
    }
    if (prev && !prev.text?.trim() && !prev.interactiveId) conAdjunto.add(key); // el adjunto llegó antes y el texto lo pisa
    lastByConv.set(key, d);
  }
  let sinCorrer = 0;
  for (const d of lastByConv.values()) {
    if (signal?.aborted) {
      // Pasó el plazo de la corrida: el mensaje ya quedó registrado (no es «nuevo» la próxima vez), así que el bot no lo responde.
      sinCorrer++;
      continue;
    }
    try {
      await maybeRunBot(tenantId, d.channel, d.externalId, d.text, d.interactiveId, d.messageExternalId, { burstWaitMs: 0, ...(conAdjunto.has(`${d.channel}:${d.externalId}`) ? { adjuntoAck: true } : {}) });
    } catch (e) {
      console.error("[bot] error en runner", e);
    }
  }
  if (sinCorrer > 0) console.error(`[instagram-sync] se cortó por tiempo: ${sinCorrer} conversación(es) sin respuesta del bot`);
  // El relleno de nombres es una consulta por corrida: solo cuando hubo mensajes nuevos o cada ~10 min (no en cada tick vacío).
  if (fresh.length > 0 || new Date(now).getMinutes() % 10 < 2) await backfillIgNames(tenantId, creds);
  return fresh.length;
}

/** Completa nombre/@usuario de conversaciones viejas (unas pocas por corrida). */
async function backfillIgNames(tenantId: string, creds: MetaCreds, limit = 8): Promise<void> {
  // Solo toca las conversaciones de la ONG dueña de las credenciales.
  const admin = getTenantDb(tenantId);
  const { data } = await admin
    .from("conversations")
    .select("id, external_id")
    .eq("channel", "instagram")
    .is("contact_handle", null)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  for (const c of data ?? []) {
    const p = await fetchIgProfile(creds, c.external_id);
    if (!p) continue;
    await admin
      .from("conversations")
      .update({ contact_name: p.name, contact_handle: p.username })
      .eq("id", c.id);
  }
}
