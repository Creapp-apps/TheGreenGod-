"use client";

import { useEffect, useState } from "react";
import { Check, ClipboardList, Copy, ExternalLink, FileText } from "lucide-react";
import { getCardRequestData, type CardRequestData } from "@/app/admin/incorporacion/actions";

/** «Datos de la solicitud»: todo lo que la persona cargó (web o enlace del bot), listo para darla de alta en REPROCANN. */
export function RequestData({ cardId }: { cardId: string }) {
  const [data, setData] = useState<CardRequestData | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    getCardRequestData(cardId)
      .then((d) => alive && setData(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [cardId]);

  if (!data) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(data!.texto);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* sin portapapeles */
    }
  }

  return (
    <section aria-label="Datos de la solicitud" className="space-y-3 rounded-xl border border-neutral-200 p-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 font-semibold"><ClipboardList className="size-4" aria-hidden /> Datos de la solicitud</h3>
        <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1 text-xs hover:bg-neutral-50">
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          {copied ? "Copiado" : "Copiar todo"}
        </button>
      </div>
      <dl className="grid grid-cols-[9rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
        {data.rows.map((r) => (
          <div key={r.label} className="contents">
            <dt className="text-neutral-500">{r.label}</dt>
            <dd className={r.value ? "break-words whitespace-pre-wrap font-medium" : "text-neutral-400"}>{r.value ?? "—"}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2 border-t border-neutral-100 pt-3">
        {data.djFirmada && (
          <a href={`/admin/leads/${data.leadId}/declaracion`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1.5 text-xs hover:bg-neutral-50">
            <FileText className="size-3.5" aria-hidden /> Declaración jurada
          </a>
        )}
        {data.hasConsent && (
          <a href={`/admin/leads/${data.leadId}/consentimiento`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1.5 text-xs hover:bg-neutral-50">
            <ExternalLink className="size-3.5" aria-hidden /> Consentimiento informado
          </a>
        )}
      </div>
    </section>
  );
}
