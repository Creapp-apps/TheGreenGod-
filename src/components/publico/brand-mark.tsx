import { cn } from "@/lib/utils";

type Props = {
  className?: string;
  /** Solo el isotipo (hoja con cruz), sin el texto. */
  compact?: boolean;
  /** Variante para fondos verdes oscuros. */
  inverted?: boolean;
};

/**
 * Marca original: hoja estilizada con una cruz recortada (cuidado/salud) +
 * wordmark en serif formal. No reproduce el logo ilustrado del cliente.
 */
export function BrandMark({ className, compact = false, inverted = false }: Props) {
  const mark = inverted ? "#ffffff" : "#1f5a43";
  const cut = inverted ? "#174432" : "#ffffff";
  const text = inverted ? "#ffffff" : "#14261e";

  return (
    <svg
      role="img"
      aria-label="The Green God"
      viewBox={compact ? "0 0 32 32" : "0 0 188 32"}
      className={cn("h-8 w-auto", className)}
      fill="none"
    >
      <path d="M16 2.5C25.5 8 27.5 18.5 16 29.5 4.5 18.5 6.5 8 16 2.5Z" fill={mark} />
      <path d="M14.8 10h2.4v4.8H22v2.4h-4.8V22h-2.4v-4.8H10v-2.4h4.8z" fill={cut} />
      {!compact && (
        <text
          x="40"
          y="22.5"
          fill={text}
          fontFamily="var(--font-source-serif), Georgia, serif"
          fontSize="20"
          fontWeight="600"
          letterSpacing="0.2"
        >
          The Green God
        </text>
      )}
    </svg>
  );
}
