"use client";

import { useEffect, useState } from "react";
import { Check, ClipboardList, Copy, FileText } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { getCardRequestData, type CardRequestData } from "@/app/admin/incorporacion/actions";

const SKELETON_WIDTHS = ["w-40", "w-24", "w-28", "w-16", "w-36", "w-44", "w-32", "w-48", "w-28", "w-24"];

/** Esqueleto con pulso escalonado: ocupa el mismo lugar que la ficha, así no salta el contenido al llegar. */
function RequestSkeleton() {
  return (
    <section aria-label="Cargando datos de la solicitud" aria-busy="true" className="space-y-3 rounded-xl border border-neutral-200 p-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="h-4 w-44 animate-pulse rounded bg-neutral-200" />
        <div className="h-7 w-24 animate-pulse rounded-md bg-neutral-100" />
      </div>
      <div className="grid grid-cols-[9rem_minmax(0,1fr)] gap-x-3 gap-y-2.5">
        {SKELETON_WIDTHS.map((w, i) => (
          <div key={i} className="contents">
            <div className="h-3.5 w-24 animate-pulse rounded bg-neutral-100" style={{ animationDelay: `${i * 70}ms` }} />
            <div className={`h-3.5 ${w} animate-pulse rounded bg-neutral-200`} style={{ animationDelay: `${i * 70 + 35}ms` }} />
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * «Datos de la solicitud»: todo lo que la persona cargó (web o enlace del bot), listo para darla de alta en REPROCANN.
 * El tablero ya los trae precargados (`initial`): se ven al instante. Sin `initial` se piden al servidor con esqueleto
 * animado y, si falla, con un botón para reintentar (antes quedaba en blanco sin avisar).
 */
export function RequestData({ cardId, initial }: { cardId: string; initial?: CardRequestData | null }) {
  const reduce = useReducedMotion();
  const preloaded = initial !== undefined;
  const [data, setData] = useState<CardRequestData | null>(initial ?? null);
  const [state, setState] = useState<"loading" | "ready" | "error">(preloaded ? "ready" : "loading");
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (preloaded) return;
    let alive = true;
    getCardRequestData(cardId)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setState("ready");
      })
      .catch(() => alive && setState("error"));
    return () => {
      alive = false;
    };
  }, [cardId, preloaded, attempt]);

  function retry() {
    setState("loading");
    setAttempt((n) => n + 1);
  }

  if (state === "loading") return <RequestSkeleton />;
  if (state === "error")
    return (
      <section aria-label="Datos de la solicitud" className="space-y-2 rounded-xl border border-neutral-200 p-4 text-sm">
        <p className="text-neutral-700">No pudimos cargar los datos de la solicitud.</p>
        <button type="button" onClick={retry} className="rounded-md border border-neutral-200 px-3 py-1.5 text-xs font-medium hover:bg-neutral-50">
          Reintentar
        </button>
      </section>
    );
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
    <motion.section
      aria-label="Datos de la solicitud"
      className="space-y-3 rounded-xl border border-neutral-200 p-4 text-sm"
      initial={preloaded || reduce ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
    >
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
      {data.djFirmada && (
        <div className="flex flex-wrap gap-2 border-t border-neutral-100 pt-3">
          <a href={`/admin/leads/${data.leadId}/declaracion`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1.5 text-xs hover:bg-neutral-50">
            <FileText className="size-3.5" aria-hidden /> Declaración jurada
          </a>
        </div>
      )}
      <div className="border-t border-neutral-100 pt-3">
        <p className="mb-2 text-xs font-medium text-neutral-500">Documentos que subió ({data.docs.filter((d) => d.ok).length}/{data.docs.length})</p>
        <ul className="flex flex-wrap gap-1.5">
          {data.docs.map((d) =>
            d.ok ? (
              <li key={d.kind}>
                <a href={`/admin/leads/${data.leadId}/documento/${d.kind}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs text-emerald-800 hover:bg-emerald-100">
                  <Check className="size-3.5" aria-hidden /> {d.label}
                </a>
              </li>
            ) : (
              <li key={d.kind} className="inline-flex items-center rounded-full border border-dashed border-neutral-300 px-2.5 py-1 text-xs text-neutral-400">
                Falta: {d.label}
              </li>
            ),
          )}
        </ul>
      </div>
    </motion.section>
  );
}
