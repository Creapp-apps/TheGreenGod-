"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Columns3, Loader2 } from "lucide-react";
import { startOnboardingForMember } from "@/app/admin/incorporacion/actions";

const ERRORS: Record<string, string> = {
  ya_tiene_pagos: "Este socio ya pagó cuotas: no necesita incorporación.",
  sin_lead: "Este socio no vino de una solicitud, así que no hay nada que incorporar.",
};

/** Lleva a un socio ya convertido, sin pagos, al tablero de incorporación (paso «Contactada»). */
export function StartOnboardingButton({ memberId }: { memberId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-1">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await startOnboardingForMember(memberId);
            if (res.ok) router.push("/admin/incorporacion");
            else setError(ERRORS[res.error ?? ""] ?? "No pudimos iniciar la incorporación. Probá de nuevo.");
          })
        }
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-neutral-200 px-3 py-2 text-sm font-medium text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-60"
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Columns3 className="size-4" aria-hidden />}
        Iniciar incorporación
      </button>
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
