"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { getDatosTramite } from "@/app/admin/conversation-actions";
import type { DatosTramite } from "@/lib/asociacion/datos-tramite";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";

/** Lo que la persona ya cargó en el bot y lo que falta (para pedírselo por privado o iniciar un alta manual). */
export function DatosTramiteDialog({ conversationId, name, onClose }: { conversationId: string; name: string; onClose: () => void }) {
  const [datos, setDatos] = useState<DatosTramite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    getDatosTramite(conversationId)
      .then((r) => {
        if (!alive) return;
        if (r.ok) setDatos(r.datos);
        else setError(r.error);
      })
      .catch(() => alive && setError("No se pudieron leer los datos."));
    return () => {
      alive = false;
    };
  }, [conversationId]);

  async function copy() {
    if (!datos) return;
    try {
      await navigator.clipboard.writeText(datos.texto);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("No se pudo copiar. Seleccioná el texto a mano.");
    }
  }

  return (
    <AnimatedModal onClose={onClose} label={`Datos del trámite de ${name}`}>
      {(close) => (
        <div className="space-y-4 p-5">
          <div>
            <h2 className="text-base font-semibold">Datos del trámite de {name}</h2>
            <p className="mt-1 text-sm text-neutral-600">
              Lo que la persona ya cargó en el bot. Si no lo completa, podés pedirle lo que falta por privado.
            </p>
          </div>
          {!datos && !error && (
            <p className="flex items-center gap-2 text-sm text-neutral-500">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Cargando…
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          {datos && (
            <>
              <p className="text-xs font-medium text-neutral-500">
                {datos.completos} de {datos.total} datos cargados
              </p>
              <dl className="divide-y divide-neutral-100 rounded-md border border-neutral-200 text-sm">
                {datos.filas.map((f) => (
                  <div key={f.label} className="grid grid-cols-[9rem_1fr] gap-3 px-3 py-2">
                    <dt className="text-neutral-500">{f.label}</dt>
                    <dd className={f.value ? "break-words text-neutral-900" : "font-medium text-amber-700"}>
                      {f.value ?? "Falta"}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-neutral-500">Incluye datos de salud: tratalos con confidencialidad.</p>
            </>
          )}
          <div className="flex justify-end gap-2">
            {datos && (
              <button
                type="button"
                onClick={copy}
                className="flex items-center gap-1 rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
              >
                {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                {copied ? "Copiado" : "Copiar datos"}
              </button>
            )}
            <button type="button" onClick={() => close()} className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm text-white hover:bg-neutral-800">
              Cerrar
            </button>
          </div>
        </div>
      )}
    </AnimatedModal>
  );
}
