"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Check, Circle, ClipboardList, Copy, FileText, Loader2, ShieldCheck, Sparkles, UploadCloud } from "lucide-react";
import { useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { getCardRequestData, type CardRequestData } from "@/app/admin/incorporacion/actions";
import { subirDocumentoSolicitud } from "@/app/admin/incorporacion/doc-actions";
import { DjDocRow } from "@/components/admin/incorporacion/dj-doc-row";
import { SolicitudDocRow } from "@/components/admin/incorporacion/solicitud-doc-row";
import { DOC_SLOTS } from "@/lib/asociacion/documentos";
import type { DocAnalisis } from "@/lib/incorporacion/doc-analysis";
import { SOLICITUD_KIND, type RequestDoc } from "@/lib/incorporacion/request-data";
import { compressForUpload, UploadCompressError } from "@/lib/files/compress-upload";
import { PROOF_ACCEPT, PROOF_MAX_BYTES, PROOF_PICK_MAX_BYTES } from "@/lib/turnos/payment-proof";
import { matchesAccept } from "@/components/ui/file-upload-card";
import { cn } from "@/lib/utils";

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
export function RequestData({ cardId, initial, part = "datos", onUploaded, phone = null, sinChat = false }: { cardId: string; initial?: CardRequestData | null; part?: "datos" | "docs"; onUploaded?: () => void; phone?: string | null; /** Cargada a mano, sin chat: la declaración jurada se firma con un enlace propio. */ sinChat?: boolean }) {
  const reduce = useReducedMotion();
  const preloaded = initial !== undefined;
  const [data, setData] = useState<CardRequestData | null>(initial ?? null);
  const [state, setState] = useState<"loading" | "ready" | "error">(preloaded ? "ready" : "loading");
  const [attempt, setAttempt] = useState(0);
  // Si el tablero se refresca con datos nuevos (p. ej. tras subir un documento), la ficha los toma.
  const [seenInitial, setSeenInitial] = useState(initial);
  if (initial !== seenInitial) {
    setSeenInitial(initial);
    if (initial !== undefined) setData(initial);
  }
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
  if (part === "docs") return <DocsPanel cardId={cardId} data={data} preloaded={preloaded} onUploaded={onUploaded} phone={phone} sinChat={sinChat} />;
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


const ESTADO_STYLE: Record<DocAnalisis["estado"], { box: string; Icon: typeof Check; label: string }> = {
  ok: { box: "bg-emerald-50 text-emerald-900", Icon: ShieldCheck, label: "IA: todo en orden" },
  aviso: { box: "bg-amber-50 text-amber-900", Icon: AlertTriangle, label: "IA: revisalo" },
  no_corresponde: { box: "bg-red-50 text-red-800", Icon: AlertTriangle, label: "IA: no parece el documento" },
  sin_revisar: { box: "bg-neutral-100 text-neutral-700", Icon: Sparkles, label: "Sin revisar con IA" },
};

type Local = { name: string; analisis: DocAnalisis; completados: string[] };

/** Documentos de la persona: los que subió ella y, si nos los mandó por otro lado (WhatsApp), los subimos nosotros acá. */
function DocsPanel({ cardId, data, preloaded, onUploaded, phone, sinChat }: { cardId: string; data: CardRequestData | null; preloaded: boolean; onUploaded?: () => void; phone: string | null; sinChat: boolean }) {
  const reduce = useReducedMotion();
  const docs: RequestDoc[] = data?.docs ?? DOC_SLOTS.map((s) => ({ kind: s.kind, label: s.label, ok: false }));
  const [local, setLocal] = useState<Record<string, Local>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const okCount = docs.filter((d) => d.ok || local[d.kind]).length;
  // Frente y dorso en un solo archivo: el dorso se oculta (ya está cargado) y el frente pasa a decir «frente y dorso».
  const bothFor = (kind: string) => {
    const other = kind.endsWith("_dorso") ? kind.replace("_dorso", "_frente") : kind.replace("_frente", "_dorso");
    const own = local[kind]?.analisis ?? docs.find((x) => x.kind === kind)?.analisis;
    const par = local[other]?.analisis ?? docs.find((x) => x.kind === other)?.analisis;
    return !!(own?.ambasCaras && par?.ambasCaras);
  };

  async function pick(kind: string, f: File | undefined) {
    if (!f || busy) return;
    setErrors((e) => ({ ...e, [kind]: "" }));
    if (!matchesAccept(f, PROOF_ACCEPT)) return setErrors((e) => ({ ...e, [kind]: "Subí una foto (JPG, PNG, WebP) o un PDF." }));
    if (f.size > PROOF_PICK_MAX_BYTES) return setErrors((e) => ({ ...e, [kind]: "El archivo pesa demasiado (máx. 30 MB)." }));
    setBusy(kind);
    try {
      const send = f.size > PROOF_MAX_BYTES ? (await compressForUpload(f, PROOF_MAX_BYTES)).file : f;
      const fd = new FormData();
      fd.set("file", send);
      const r = await subirDocumentoSolicitud(cardId, kind, fd);
      if (r.ok) {
        const item = { name: r.name || f.name, analisis: r.analisis, completados: r.completados };
        setLocal((l) => ({ ...l, [kind]: item, ...(r.tambien ? { [r.tambien]: { ...item, completados: [] } } : {}) }));
        onUploaded?.();
      } else {
        setErrors((e) => ({ ...e, [kind]: UPLOAD_ERR[r.error] ?? UPLOAD_ERR.error }));
      }
    } catch (e) {
      setErrors((x) => ({ ...x, [kind]: e instanceof UploadCompressError ? e.message : UPLOAD_ERR.error }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <motion.section aria-label="Documentos" className="space-y-3 text-sm" initial={preloaded || reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Documentos <span className="font-normal text-neutral-500">({okCount}/{docs.length})</span></h3>
        {data?.djFirmada && (
          <a href={`/admin/leads/${data.leadId}/declaracion`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1.5 text-xs hover:bg-neutral-50">
            <FileText className="size-3.5" aria-hidden /> Declaración jurada
          </a>
        )}
      </div>
      <p className="text-xs text-neutral-500">Si la persona te los mandó por WhatsApp, arrastralos acá o tocá «Subir»: cuentan como completados y la IA los lee y completa los datos que falten.</p>
      <ul className="space-y-2">
        {docs.filter((d) => !(d.kind.endsWith("_dorso") && bothFor(d.kind))).map((d) => {
          if (d.kind === SOLICITUD_KIND) return data ? <SolicitudDocRow key={d.kind} cardId={cardId} leadId={data.leadId} firmada={!!data.solicitudFirmada} papel={data.papel} phone={phone} onChanged={onUploaded} /> : null;
          const l = local[d.kind];
          const juntas = d.kind.endsWith("_frente") && bothFor(d.kind);
          const label = juntas ? d.label.replace("· frente", "· frente y dorso") : d.label;
          const ok = d.ok || !!l;
          const a = l?.analisis ?? d.analisis;
          const st = a ? ESTADO_STYLE[a.estado] : null;
          const isBusy = busy === d.kind;
          return (
            <li
              key={d.kind}
              onDragOver={(e) => { e.preventDefault(); setOver(d.kind); }}
              onDragLeave={() => setOver((o) => (o === d.kind ? null : o))}
              onDrop={(e) => { e.preventDefault(); setOver(null); void pick(d.kind, e.dataTransfer.files?.[0]); }}
              className={cn("rounded-xl border px-3 py-2.5 transition-colors", over === d.kind ? "border-neutral-900 bg-neutral-50" : ok ? "border-emerald-200 bg-emerald-50/50" : "border-dashed border-neutral-300")}
            >
              <div className="flex items-center gap-2">
                {isBusy ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden /> : ok ? <Check className="size-4 shrink-0 text-emerald-700" aria-hidden /> : <Circle className="size-4 shrink-0 text-neutral-400" aria-hidden />}
                <span className={cn("min-w-0 flex-1 truncate font-medium", !ok && "text-neutral-500")}>{label}</span>
                {isBusy ? <span className="text-xs text-neutral-500">Subiendo y leyendo…</span> : (
                  <span className="flex shrink-0 items-center gap-1.5">
                    {d.ok && data && <a href={`/admin/leads/${data.leadId}/documento/${d.kind}`} target="_blank" rel="noopener noreferrer" className="rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs hover:bg-neutral-50">Ver</a>}
                    <button type="button" disabled={!!busy} onClick={() => inputs.current[d.kind]?.click()} className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs hover:bg-neutral-50 disabled:opacity-50">
                      <UploadCloud className="size-3.5" aria-hidden /> {ok ? "Reemplazar" : "Subir"}
                    </button>
                  </span>
                )}
                <input ref={(el) => { inputs.current[d.kind] = el; }} type="file" accept={PROOF_ACCEPT} className="sr-only" tabIndex={-1} aria-label={`Subir ${label}`} onChange={(e) => { void pick(d.kind, e.target.files?.[0]); e.target.value = ""; }} />
              </div>
              {!ok && !isBusy && <p className="mt-1 pl-6 text-xs text-neutral-400">Arrastrá el archivo acá o tocá «Subir».</p>}
              {errors[d.kind] && <p role="alert" className="mt-1.5 pl-6 text-xs text-red-700">{errors[d.kind]}</p>}
              {ok && !isBusy && a && st && (
                <div className={cn("mt-2 space-y-1 rounded-lg px-3 py-2 text-xs", st.box)}>
                  <p className="flex items-center gap-1.5 font-semibold"><st.Icon className="size-3.5" aria-hidden /> {st.label}</p>
                  {a.mensajes.map((m, i) => <p key={i}>{m}</p>)}
                  {l && l.completados.length > 0 && <p className="font-medium">Completó en la solicitud: {l.completados.join(", ")}.</p>}
                </div>
              )}
            </li>
          );
        })}
        {sinChat && data && <DjDocRow cardId={cardId} leadId={data.leadId} firmada={data.djFirmada} papel={data.papel} phone={phone} onChanged={onUploaded} />}
      </ul>
    </motion.section>
  );
}

const UPLOAD_ERR: Record<string, string> = {
  archivo_grande: "El archivo pesa demasiado. Probá con otra foto.",
  tipo_no_permitido: "Subí una foto (JPG, PNG, WebP) o un PDF.",
  archivo_invalido: "No pudimos leer el archivo. Probá con otro.",
  solicitud: "Esta persona no tiene una solicitud donde guardar el documento.",
  error: "No pudimos subirlo. Probá de nuevo.",
};
