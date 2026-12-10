"use client";

import { useId, useState } from "react";
import { Info } from "lucide-react";

/**
 * Ícono de ayuda con globo de texto: se abre con hover, foco de teclado o toque, y se cierra con Escape.
 * Accesible: el botón apunta al globo con aria-describedby (role="tooltip").
 */
export function InfoTooltip({ text, label = "Más información" }: { text: string; label?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex align-middle" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.preventDefault();
          setOpen((o) => !o);
        }}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        className="inline-flex size-4 items-center justify-center rounded-full text-neutral-400 outline-none transition-colors hover:text-neutral-700 focus-visible:ring-2 focus-visible:ring-neutral-900/20"
      >
        <Info className="size-3.5" aria-hidden />
      </button>
      <span
        id={id}
        role="tooltip"
        className={`absolute left-1/2 top-full z-20 mt-1.5 w-64 max-w-[80vw] -translate-x-1/2 rounded-md bg-neutral-900 px-3 py-2 text-left text-xs font-normal normal-case leading-snug tracking-normal text-white shadow-lg ${open ? "block" : "hidden"}`}
      >
        {text}
      </span>
    </span>
  );
}
