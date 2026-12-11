/* eslint-disable @typescript-eslint/no-explicit-any */

export type ParsedWhatsAppMessage = {
  text: string | null;
  interactiveId: string | null;
  mediaType: string | null;
  /** Solo en media: `wa:<id>`. Meta no da una URL pública: el panel baja el archivo con el token de la ONG (api/admin/media). */
  mediaUrl?: string;
};

/** Prefijo de `messages.media_url` para media de WhatsApp (id de Meta, no una URL). */
export const WA_MEDIA_PREFIX = "wa:";

// Normaliza un mensaje entrante de WhatsApp: texto, toque de botón/lista
// (interactive), respuesta rápida de plantilla (button) o media.
export function parseWhatsAppMessage(msg: any): ParsedWhatsAppMessage {
  const type = msg?.type;
  if (type === "text") {
    return { text: msg.text?.body ?? null, interactiveId: null, mediaType: null };
  }
  if (type === "interactive") {
    const r = msg.interactive?.button_reply ?? msg.interactive?.list_reply;
    return {
      text: r?.title ?? null,
      interactiveId: r?.id ?? null,
      mediaType: r ? null : "interactive",
    };
  }
  if (type === "button") {
    return {
      text: msg.button?.text ?? null,
      interactiveId: msg.button?.payload ?? null,
      mediaType: null,
    };
  }
  const id = type ? msg?.[type]?.id : null;
  return {
    text: null,
    interactiveId: null,
    mediaType: type ?? null,
    ...(typeof id === "string" && id ? { mediaUrl: `${WA_MEDIA_PREFIX}${id}` } : {}),
  };
}
