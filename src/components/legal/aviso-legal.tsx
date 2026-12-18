import { LEGAL } from "@/lib/legal/legal-copy";

const TEXTO = { pie: LEGAL.pie, dispensa: LEGAL.dispensa, aporte: LEGAL.aporte } as const;

/** Aviso legal de uso EXCLUSIVAMENTE medicinal. Niveles: pie (cada pantalla), dispensa (pedido) y aporte (pago/ticket). */
export function AvisoLegal({ nivel, destacado: forzado, className = "" }: { nivel: keyof typeof TEXTO; /** Recuadro bien visible (por defecto solo dispensa y aporte; el pie es discreto). */ destacado?: boolean; className?: string }) {
  const destacado = forzado ?? nivel !== "pie";
  return (
    <p
      role="note"
      className={`text-xs leading-relaxed ${destacado ? "rounded-xl border border-pub-lime/30 bg-pub-lime/5 px-4 py-3 text-pub-on-night" : "text-pub-on-night-dim"} ${className}`}
    >
      {TEXTO[nivel]}
    </p>
  );
}
