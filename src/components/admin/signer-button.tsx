"use client";

import { useEffect, useRef, useState } from "react";
import { PenLine } from "lucide-react";
import { cn } from "@/lib/utils";

/** «Firmar como»: ajuste del compositor, plegado en un botón con popover (en vez de una barra fija). La firma se antepone a lo que se envía. */
export function SignerButton({ signer, onChange }: { signer: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const firma = signer.trim();
  return (
    <div ref={ref} className="relative shrink-0 max-md:hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Firma de tus mensajes"
        title={firma ? `Firmás como «${firma}»` : "Sin firma: tocá para configurarla"}
        className={cn(
          "relative flex size-10 items-center justify-center rounded-md border transition hover:bg-neutral-50",
          open ? "border-neutral-400 bg-neutral-50 text-neutral-900" : "border-neutral-200 text-neutral-600",
        )}
      >
        <PenLine className="size-4" aria-hidden="true" />
        {firma ? <span aria-hidden className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-emerald-500" /> : null}
      </button>
      {open ? (
        <div role="dialog" aria-label="Firma" className="absolute bottom-full left-0 z-30 mb-2 w-72 rounded-xl border border-neutral-200 bg-white p-3 shadow-lg">
          <label htmlFor="signer" className="text-sm font-medium text-neutral-900">Firmar como</label>
          <input
            id="signer"
            autoFocus
            value={signer}
            onChange={(e) => onChange(e.target.value.slice(0, 40))}
            placeholder="Sin firma"
            className="mt-1.5 h-9 w-full rounded-lg border border-neutral-200 px-3 text-sm text-neutral-900"
          />
          <p className="mt-2 text-xs text-neutral-500">Se antepone a tus mensajes: «{firma || "…"}: hola».</p>
        </div>
      ) : null}
    </div>
  );
}
