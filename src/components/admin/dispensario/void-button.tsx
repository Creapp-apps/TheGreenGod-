"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Loader2 } from "lucide-react";
import { voidDispensation } from "@/app/admin/dispensario/actions";

export function VoidButton({ id, ticket }: { id: string; ticket: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function confirm() {
    setError(null);
    start(async () => {
      const r = await voidDispensation(id, reason);
      if (r.ok) {
        setOpen(false);
        router.refresh();
      } else setError(r.error === "motivo_requerido" ? "Indicá el motivo (mínimo 3 caracteres)." : "No se pudo anular.");
    });
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1 text-xs text-red-700 hover:bg-red-50">
        <Ban className="size-3" /> Anular
      </button>
      {open && (
        <div role="alertdialog" aria-modal="true" aria-label="Anular dispensa" className="fixed inset-0 z-[80] flex items-center justify-center bg-black/45 p-4" onClick={(e) => e.target === e.currentTarget && !pending && setOpen(false)}>
          <div className="w-full max-w-md space-y-3 rounded-xl bg-white p-5 shadow-xl">
            <h2 className="text-base font-semibold">Anular comprobante N° {ticket}</h2>
            <p className="text-sm text-neutral-600">
              La dispensa no se borra: queda registrada como anulada, con su motivo, y deja de sumar en los acumulados del socio.
            </p>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Motivo de la anulación" className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900" autoFocus />
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} disabled={pending} className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100">Volver</button>
              <button type="button" onClick={confirm} disabled={pending} className="flex items-center gap-2 rounded-md bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60">
                {pending && <Loader2 className="size-4 animate-spin" />} Anular dispensa
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
