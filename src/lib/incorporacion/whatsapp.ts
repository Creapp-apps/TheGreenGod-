import { digitsOnly } from "@/lib/phone/ar-phone";

const MIN_DIGITS = 10;

/** Enlace para abrir WhatsApp con el mensaje ya escrito. Null si no hay un teléfono utilizable. */
export function whatsappUrl(phone: string | null | undefined, text: string): string | null {
  const digits = digitsOnly(phone ?? "");
  if (digits.length < MIN_DIGITS) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
