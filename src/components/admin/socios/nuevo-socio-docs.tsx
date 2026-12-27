"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Loader2 } from "lucide-react";
import { empezarCargaManual, getCargaManual } from "@/app/admin/incorporacion/manual-actions";
import type { CardRequestData } from "@/lib/incorporacion/request-data";
import { RequestData } from "@/components/admin/incorporacion/request-data";
import { ConvertDialog } from "@/components/admin/socios/convert-dialog";

/**
 * «Nuevo socio», paso 1: los documentos. Se suben todos (la IA los lee y completa los datos, incluido el nombre del DNI) y recién
 * después se arma el legajo. Para corregir algo se vuelve a subir el documento: todo sale de esta carga inicial.
 */
export function NuevoSocioDocs() {
  const router = useRouter();
  const [card, setCard] = useState<{ cardId: string; leadId: string } | null>(null);
  const [data, setData] = useState<CardRequestData | null>(null);
  const [nombre, setNombre] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [armar, setArmar] = useState(false);
  const started = useRef(false);

  const load = useCallback(async (cardId: string) => {
    const r = await getCargaManual(cardId);
    if (!r) return setError("No pudimos cargar la ficha. Recargá la página.");
    setData(r.data);
    setNombre(r.nombre);
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    empezarCargaManual()
      .then(async (r) => {
        if (!r.ok) return setError("No pudimos empezar la carga. Probá de nuevo.");
        setCard({ cardId: r.cardId, leadId: r.leadId });
        await load(r.cardId);
      })
      .catch(() => setError("No pudimos empezar la carga. Probá de nuevo."));
  }, [load]);

  const dniOk = !!data?.docs.some((d) => d.kind === "dni_frente" && d.ok);
  const subidos = data?.docs.filter((d) => d.ok && d.kind !== "solicitud_alta").length ?? 0;

  return (
    <div className="space-y-5">
      <ol aria-label="Pasos" className="flex flex-wrap gap-1.5">
        <li className="flex items-center gap-1.5 rounded-full border border-neutral-900 bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white"><span className="tabular-nums">1</span> Documentos</li>
        <li className="flex items-center gap-1.5 rounded-full border border-neutral-200 px-3 py-1.5 text-xs text-neutral-500"><span className="tabular-nums">2</span> Armar legajo</li>
      </ol>
      <p className="text-sm text-neutral-500">
        Subí los documentos de la persona: la IA los lee y completa los datos. Después armás el legajo con todo precargado. Si hay que corregir algo, volvé a subir el documento.
      </p>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!error && (!card || !data) && (
        <p className="flex items-center gap-2 text-sm text-neutral-500"><Loader2 className="size-4 animate-spin" aria-hidden /> Preparando la carga…</p>
      )}

      {card && data && (
        <>
          {nombre && (
            <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-800">
              <Check className="size-4" aria-hidden /> {nombre}
            </p>
          )}
          <div className="rounded-xl border border-neutral-200 p-4">
            <RequestData key={card.cardId} cardId={card.cardId} initial={data} part="docs" onUploaded={() => void load(card.cardId)} phone={null} sinChat />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-4">
            <p className="text-xs text-neutral-500">{dniOk ? `${subidos} documento${subidos === 1 ? "" : "s"} cargado${subidos === 1 ? "" : "s"}.` : "Empezá por el DNI: de ahí sale el nombre y la mayoría de los datos."}</p>
            <button
              type="button"
              disabled={!dniOk}
              onClick={() => setArmar(true)}
              className="flex items-center gap-1.5 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
            >
              Continuar: armar legajo <ArrowRight className="size-4" />
            </button>
          </div>
        </>
      )}

      {armar && card && (
        <ConvertDialog leadId={card.leadId} cardId={card.cardId} onClose={() => setArmar(false)} onDone={() => router.push(`/admin/incorporacion?abrir=${card.cardId}`)} />
      )}
    </div>
  );
}
