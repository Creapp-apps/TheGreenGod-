import { MessageCircle } from "lucide-react";
import { waMeUrl } from "@/lib/phone/wa-link";
import { cn } from "@/lib/utils";

/**
 * «Escribir por WhatsApp»: abre WhatsApp (web o celular) con un chat directo a ese teléfono, como lo haría una persona.
 * No pasa por la API: no tiene ventana de 24 h ni plantillas, pero lo que se escriba ahí NO queda en la bandeja ni lo ve el bot.
 * Sin un teléfono utilizable no se muestra. `relative z-10` para poder usarlo sobre tarjetas con enlace a pantalla completa.
 */
export function WhatsappButton({
  phone,
  text,
  label = "Escribir por WhatsApp",
  compact = false,
  className,
}: {
  phone: string | null | undefined;
  /** Mensaje precargado (opcional). */
  text?: string;
  label?: string;
  /** Solo el ícono (para filas apretadas); el rótulo queda como `aria-label` y tooltip. */
  compact?: boolean;
  className?: string;
}) {
  const href = waMeUrl(phone, text);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={`${label} (se abre en una pestaña nueva; el mensaje no queda en la bandeja)`}
      aria-label={compact ? label : undefined}
      className={cn(
        "relative z-10 inline-flex items-center gap-1.5 rounded-md border border-green-600/30 bg-green-50 text-green-800 hover:bg-green-100",
        compact ? "p-1" : "px-2 py-1 text-xs font-medium",
        className,
      )}
    >
      <MessageCircle className="size-3.5" aria-hidden="true" />
      {compact ? null : label}
    </a>
  );
}
