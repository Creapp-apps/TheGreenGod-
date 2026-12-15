"use client";

import { useEffect, useState } from "react";
import { Check, Circle, ClipboardList, Copy, FileText } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { getCardRequestData, type CardRequestData } from "@/app/admin/incorporacion/actions";

const GROUPS = [
  { title: "Personales", labels: ["Nombre y apellido", "DNI", "Fecha de nacimiento", "Edad"] },
  { title: "Contacto", labels: ["Teléfono", "Email", "Código de vinculación"] },
  { title: "Domicilio", labels: ["Domicilio", "Localidad", "Provincia"] },
  { title: "Médicos", labels: ["Médico tratante", "Matrícula", "Diagnóstico", "Consentimiento vs. formulario"] },
];

const SKELETON_WIDTHS = ["w-40", "w-24", "w-28", "w-16", "w-36", "w-44", "w-32", "w-48", "w-28", "w-24"];

/** Esqueleto con pulso escalonado: ocupa el mismo lugar que la ficha, así no salta el contenido al llegar. */
function RequestSkeleton() {
  return (
    <section aria-label="Cargando datos de la solicitud" aria-busy="true" className="space-y-3 text-sm">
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
export function RequestData({ cardId, initial, part = "datos" }: { cardId: string; initial?: CardRequestData | null; part?: "datos" | "docs" }) {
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
      <section aria-label="Datos de la solicitud" className="space-y-2 text-sm">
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

  const filled = data.rows.filter((r) => r.value);
  const empty = data.rows.filter((r) => !r.value);
  const byLabel = new Map(filled.map((r) => [r.label, r]));
  const used = new Set<string>();
  const groups = GROUPS.map((g) => ({
    title: g.title,
    rows: g.labels.flatMap((l) => {
      const r = byLabel.get(l);
      if (r) used.add(l);
      return r ? [r] : [];
    }),
  }));
  const otros = filled.filter((r) => !used.has(r.label));
  if (otros.length) groups.push({ title: "Otros", rows: otros });

  if (part === "docs") {
    const okCount = data.docs.filter((d) => d.ok).length;
    return (
      <motion.section aria-label="Documentos" className="space-y-3 text-sm" initial={preloaded || reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">Documentos que subió <span className="font-normal text-neutral-500">({okCount}/{data.docs.length})</span></h3>
          {data.djFirmada && (
            <a href={`/admin/leads/${data.leadId}/declaracion`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1.5 text-xs hover:bg-neutral-50">
              <FileText className="size-3.5" aria-hidden /> Declaración jurada
            </a>
          )}
        </div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {data.docs.map((d) =>
            d.ok ? (
              <li key={d.kind}>
                <a href={`/admin/leads/${data.leadId}/documento/${d.kind}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-emerald-900 hover:bg-emerald-100">
                  <Check className="size-4 shrink-0" aria-hidden /> <span className="min-w-0 flex-1 truncate">{d.label}</span> <span className="text-xs">Ver</span>
                </a>
              </li>
            ) : (
              <li key={d.kind} className="flex items-center gap-2 rounded-lg border border-dashed border-neutral-300 px-3 py-2.5 text-neutral-400">
                <Circle className="size-4 shrink-0" aria-hidden /> <span className="min-w-0 flex-1 truncate">{d.label}</span> <span className="text-xs">Falta</span>
              </li>
            ),
          )}
        </ul>
      </motion.section>
    );
  }

  return (
    <motion.section aria-label="Datos de la solicitud" className="space-y-4 text-sm" initial={preloaded || reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 font-semibold"><ClipboardList className="size-4" aria-hidden /> Datos de la solicitud</h3>
        <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1 text-xs hover:bg-neutral-50">
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          {copied ? "Copiado" : "Copiar todo"}
        </button>
      </div>
      {groups.filter((g) => g.rows.length).map((g) => (
        <div key={g.title} className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">{g.title}</p>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {g.rows.map((r) => (
              <div key={r.label} className="min-w-0">
                <dt className="text-xs text-neutral-500">{r.label}</dt>
                <dd className="break-words whitespace-pre-wrap font-medium">{r.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      {empty.length > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <span className="font-semibold">Sin completar ({empty.length}):</span> {empty.map((r) => r.label).join(", ")}
        </p>
      )}
    </motion.section>
  );
}
