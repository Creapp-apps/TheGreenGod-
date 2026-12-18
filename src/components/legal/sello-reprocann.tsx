import { LEGAL } from "@/lib/legal/legal-copy";

type Props = {
  /** «barra»: fila ancha con leyenda completa. «compacto»: logos chicos con la leyenda corta. */
  variant?: "barra" | "compacto";
  /** N.º de inscripción de la ONG ante REPROCANN (Ajustes). */
  registro?: string | null;
  className?: string;
};

/**
 * Sello de la ONG inscripta en el programa REPROCANN con los logos oficiales (blancos: para fondos oscuros).
 * No afirma aval del Ministerio: dice que la ONG está inscripta/aprobada en el programa.
 */
export function SelloReprocann({ variant = "barra", registro, className = "" }: Props) {
  const reg = registro?.trim();
  const compact = variant === "compacto";
  return (
    <div role="group" aria-label={LEGAL.selloTitulo} className={`flex flex-wrap items-center justify-center gap-x-5 gap-y-2 ${className}`}>
      <div className="flex items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/reprocann/reprocann.png" alt="REPROCANN, Registro del Programa Cannabis" className={compact ? "h-6 w-auto" : "h-9 w-auto sm:h-10"} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/reprocann/ministerio-salud.png" alt="Ministerio de Salud, Argentina" className={compact ? "h-7 w-auto" : "h-10 w-auto sm:h-11"} />
      </div>
      <p className={`${compact ? "text-[11px]" : "text-xs sm:text-sm"} text-center font-semibold leading-snug tracking-wide`}>
        {compact ? LEGAL.selloTitulo : LEGAL.sello}
        {reg && <span className="block font-normal opacity-80">N.º de inscripción: {reg}</span>}
      </p>
    </div>
  );
}
