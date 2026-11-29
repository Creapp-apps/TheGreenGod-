import Image from "next/image";
import { cn } from "@/lib/utils";

type Props = {
  className?: string;
  /** Reservado por compatibilidad; el logo es el mismo en todos los fondos. */
  compact?: boolean;
  /** Reservado por compatibilidad; el logo ilustrado funciona en claro y oscuro. */
  inverted?: boolean;
};

// Logo oficial de The Green God (PNG transparente). Se usa en header, footer y
// splash. Funciona sobre fondos claros y oscuros por ser transparente.
export function BrandMark({ className }: Props) {
  return (
    <Image
      src="/logo-thegreengod.png"
      alt="The Green God"
      width={800}
      height={614}
      priority
      className={cn("h-10 w-auto", className)}
    />
  );
}
