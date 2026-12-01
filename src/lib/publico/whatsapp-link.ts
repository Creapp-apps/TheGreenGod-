/** URL del chat del bot a partir de WHATSAPP_CHAT_NUMBER. Solo dígitos; null si falta o es inválido. */
export function whatsappChatUrl(raw: string | undefined | null): string | null {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return `https://wa.me/${digits}`;
}
