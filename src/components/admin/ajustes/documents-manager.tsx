"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { AlertTriangle, CheckCircle2, ExternalLink, FileText, Lock, Trash2 } from "lucide-react";
import { deleteOrgDocument, confirmOrgDocumentUpload, getOrgDocumentUrl, prepareOrgDocumentUpload, setReprocannStatus, type OrgDocFile } from "@/app/admin/ajustes/documentos/actions";
import { DOC_LIMITS, ORG_DOCS, formatBytes, missingDocs, requiredDocKeys, type ReprocannStatus } from "@/lib/org/documents";
import { uploadDirect } from "@/lib/files/direct-upload";
import { compressForUpload, UploadCompressError } from "@/lib/files/compress-upload";
import { cn } from "@/lib/utils";
import { FileUploadCard, matchesAccept } from "@/components/ui/file-upload-card";
import { useUploadItems } from "@/components/ui/use-upload-items";

const fmtDate = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
const ACCEPT = Object.keys(DOC_LIMITS.types).join(",");
const MAX_MB = DOC_LIMITS.maxBytes / 1024 / 1024;

const CASCADE = { duration: 0.55, ease: [0.22, 1, 0.36, 1] } as const;

export function DocumentsManager({ files, reprocann }: { files: OrgDocFile[]; reprocann: ReprocannStatus }) {
  const router = useRouter();
  const [status, setStatus] = useState<ReprocannStatus>(reprocann);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [savingStatus, startStatus] = useTransition();
  const byKey = new Map<string, OrgDocFile[]>();
  for (const f of files) byKey.set(f.doc_key, [...(byKey.get(f.doc_key) ?? []), f]);
  const required = requiredDocKeys(status);
  const missing = missingDocs(files.map((f) => f.doc_key), status);
  const done = required.length - missing.length;
  const complete = missing.length === 0;
  const noReprocann = status === "no_tengo";
  const def = (k: string) => ORG_DOCS.find((d) => d.key === k)!;

  function pick(next: ReprocannStatus) {
    if (next === status || savingStatus) return;
    const prev = status;
    setStatus(next); // al instante: la animación no espera al servidor
    setStatusError(null);
    startStatus(async () => {
      const res = await setReprocannStatus(next);
      if (!res.ok) {
        setStatus(prev);
        return setStatusError(res.error ?? "No se pudo guardar.");
      }
      router.refresh();
    });
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-4">
        {/* Estado general: alerta mientras falte algún obligatorio */}
        <div
          role={complete ? "status" : "alert"}
          className={cn("rounded-xl border p-4", complete ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50")}
        >
          <div className="flex items-start gap-3">
            {complete ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-700" /> : <AlertTriangle className="tgg-breathe mt-0.5 size-5 shrink-0 text-red-600" />}
            <div className="min-w-0 flex-1">
              <p className={cn("text-sm font-semibold", complete ? "text-emerald-900" : "text-red-800")}>
                {complete ? "Documentación obligatoria completa" : `Documentación incompleta: faltan ${missing.length} de ${required.length} documentos obligatorios`}
              </p>
              <p className={cn("text-sm", complete ? "text-emerald-800" : "text-red-700")}>
                {complete
                  ? "Están cargados los documentos obligatorios de la ONG."
                  : "El panel mantiene esta alerta hasta que estén cargados los documentos obligatorios."}
              </p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/70" aria-hidden>
                <motion.div
                  className={cn("h-full rounded-full", complete ? "bg-emerald-600" : "bg-red-500")}
                  initial={{ width: 0 }}
                  animate={{ width: `${(done / required.length) * 100}%` }}
                  transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                />
              </div>
              <p className="mt-1 text-xs tabular-nums text-neutral-600">{done} de {required.length} cargados</p>
            </div>
          </div>
        </div>

        <p className="text-xs text-neutral-500">
          Formatos: PDF, JPG, PNG o WebP. Si un archivo pesa más de {MAX_MB} MB se comprime solo antes de subirlo.
          Podés subir hasta {DOC_LIMITS.maxFilesPerDoc} archivos por documento (por ejemplo, frente y dorso).
        </p>

        <ul className="space-y-3">
          <li className="tgg-rise">
            <DocCard def={def("estatuto")} files={byKey.get("estatuto") ?? []} required />
          </li>

          <li className="tgg-rise" style={{ "--d": "0.04s" } as React.CSSProperties}>
            <DocCard
              def={def("reprocann_ong")}
              files={byKey.get("reprocann_ong") ?? []}
              required={!noReprocann}
              locked={noReprocann}
              lockedNote="Bloqueado: marcaste que no tenés la inscripción. Cargá el recurso de amparo."
              header={
                <ReprocannToggle status={status} onChange={pick} disabled={savingStatus} />
              }
            />
            {statusError ? <p role="alert" className="mt-2 text-sm text-red-600">{statusError}</p> : null}
          </li>

          {/* Cascada: el amparo se despliega suave debajo de la inscripción cuando NO TENGO */}
          <AnimatePresence initial={false}>
            {noReprocann ? (
              <motion.li
                key="amparo"
                initial={{ opacity: 0, height: 0, y: -12 }}
                animate={{ opacity: 1, height: "auto", y: 0 }}
                exit={{ opacity: 0, height: 0, y: -12 }}
                transition={CASCADE}
                style={{ overflow: "hidden" }}
              >
                <DocCard def={def("amparo")} files={byKey.get("amparo") ?? []} required />
              </motion.li>
            ) : null}
          </AnimatePresence>

        </ul>
      </div>
    </MotionConfig>
  );
}

/** «SI TENGO / NO TENGO» la inscripción en el REPROCANN: con NO TENGO se exige el recurso de amparo. */
function ReprocannToggle({ status, onChange, disabled }: { status: ReprocannStatus; onChange: (s: ReprocannStatus) => void; disabled: boolean }) {
  const opts: { v: ReprocannStatus; label: string }[] = [
    { v: "tengo", label: "SI TENGO" },
    { v: "no_tengo", label: "NO TENGO" },
  ];
  return (
    <div role="radiogroup" aria-label="¿Tenés la inscripción en el REPROCANN?" className="relative mt-3 inline-flex rounded-xl bg-neutral-100 p-1">
      {opts.map((o) => (
        <button
          key={o.v}
          type="button"
          role="radio"
          aria-checked={status === o.v}
          disabled={disabled}
          onClick={() => onChange(o.v)}
          className={cn("relative rounded-lg px-4 py-1.5 text-xs font-semibold tracking-wide transition-colors", status === o.v ? "text-white" : "text-neutral-600 hover:text-neutral-900")}
        >
          {status === o.v ? <motion.span layoutId="reprocann-pill" aria-hidden className="absolute inset-0 rounded-lg bg-neutral-900" transition={{ type: "spring", stiffness: 520, damping: 40 }} /> : null}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

function DocCard({ def, files, required = false, locked = false, lockedNote, header }: { def: (typeof ORG_DOCS)[number]; files: OrgDocFile[]; required?: boolean; locked?: boolean; lockedNote?: string; header?: React.ReactNode }) {
  const router = useRouter();
  const up = useUploadItems();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const has = files.length > 0;

  function upload(file: File | undefined) {
    if (!file) return;
    setError(null);
    setNotice(null);
    // Un solo archivo en vuelo por documento: el anterior (listo o con error) se descarta.
    up.clear();
    if (!matchesAccept(file, ACCEPT)) {
      up.add(file, { status: "error", errorMessage: "Ese formato no se acepta. Subí un PDF, JPG, PNG o WebP." });
      return;
    }
    const id = up.add(file, { progress: 10 });
    start(async () => {
      // Si pesa más del límite se comprime en el navegador (sin pérdida visible) antes de subir.
      let toSend = file;
      if (file.size > DOC_LIMITS.maxBytes) {
        up.patch(id, { progress: 20, message: "Comprimiendo para que entre en el límite…" });
        try {
          const res = await compressForUpload(file, DOC_LIMITS.maxBytes, undefined, (f) => up.patch(id, { progress: 20 + Math.round(f * 30) }));
          toSend = res.file;
          if (res.reduced) setNotice("Para que entre en 10 MB se redujo la resolución de las imágenes. Revisá que el documento se lea bien.");
        } catch (e) {
          return up.patch(id, { status: "error", errorMessage: e instanceof UploadCompressError ? e.message : "No se pudo comprimir el archivo." });
        }
      }
      up.patch(id, { progress: 55, message: "Subiendo…" });
      // El archivo va directo a Storage (no por la función: Vercel corta los pedidos de más de ~4,5 MB).
      const prep = await prepareOrgDocumentUpload({ doc_key: def.key, mime: toSend.type, size: toSend.size });
      if (!prep.ok) return up.patch(id, { status: "error", errorMessage: prep.error });
      const sent = await uploadDirect("org-documents", prep.path, prep.token, toSend);
      if (!sent.ok) return up.patch(id, { status: "error", errorMessage: "No se pudo subir el archivo. Probá de nuevo." });
      up.patch(id, { progress: 90, message: "Guardando…" });
      const res = await confirmOrgDocumentUpload({ doc_key: def.key, path: prep.path, name: toSend.name, mime: toSend.type });
      if (!res.ok) return up.patch(id, { status: "error", errorMessage: res.error ?? "No se pudo guardar." });
      up.patch(id, { status: "completed", progress: 100, message: undefined });
      setTimeout(() => up.remove(id), 2000);
      router.refresh();
    });
  }

  function open(id: string) {
    setError(null);
    start(async () => {
      const res = await getOrgDocumentUrl(id);
      if (res.ok && res.url) window.open(res.url, "_blank", "noopener,noreferrer");
      else setError(res.error ?? "No se pudo abrir.");
    });
  }

  function remove(id: string) {
    setError(null);
    start(async () => {
      const res = await deleteOrgDocument(id);
      setConfirmId(null);
      if (!res.ok) return setError(res.error ?? "No se pudo eliminar.");
      router.refresh();
    });
  }

  return (
    <div className={cn("rounded-xl border p-4 transition-all duration-500", locked ? "border-neutral-200 bg-neutral-50 opacity-70" : "bg-white", !locked && (has || !required ? "border-neutral-200" : "border-red-200"))}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{def.title}</h3>
            <span className={cn("rounded px-2 py-0.5 text-xs font-medium", locked ? "bg-neutral-200 text-neutral-600" : has ? "bg-emerald-50 text-emerald-800" : required ? "bg-red-50 text-red-700" : "bg-neutral-100 text-neutral-600")}>
              {locked ? "Bloqueado" : has ? "Cargado" : required ? "Falta" : "Opcional"}
            </span>
            {required && !locked ? <span className="text-xs font-medium text-neutral-500">Obligatorio</span> : null}
          </div>
          <p className="mt-0.5 text-sm text-neutral-500">{def.description}</p>
        </div>
      </div>
      {header}

      {locked ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-neutral-500"><Lock className="size-3.5" aria-hidden /> {lockedNote}</p>
      ) : files.length < DOC_LIMITS.maxFilesPerDoc ? (
        <FileUploadCard
          compact
          className="mt-3"
          ariaLabel={`${has ? "Agregar otro archivo" : "Subir archivo"}: ${def.title}`}
          dropLabel={has ? "Elegí otro archivo o arrastralo acá." : "Elegí un archivo o arrastralo acá."}
          hint={`PDF, JPG, PNG o WebP. Si pesa más de ${MAX_MB} MB se comprime solo.`}
          accept={ACCEPT}
          disabled={pending}
          files={up.items}
          onFilesChange={(fs) => upload(fs[0])}
          onFileRemove={up.remove}
        />
      ) : (
        <p className="mt-3 text-xs text-neutral-500">Llegaste al máximo de {DOC_LIMITS.maxFilesPerDoc} archivos para este documento.</p>
      )}

      <AnimatePresence initial={false}>
        {files.map((f) => (
          <motion.div
            key={f.id}
            layout
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-neutral-50 px-3 py-2">
              <FileText className="size-4 shrink-0 text-neutral-500" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{f.file_name}</p>
                <p className="text-xs text-neutral-500">{formatBytes(f.size_bytes)} · cargado el {fmtDate.format(new Date(f.uploaded_at))}</p>
              </div>
              <button type="button" onClick={() => open(f.id)} disabled={pending} className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-white disabled:opacity-50">
                <ExternalLink className="size-3.5" /> Ver
              </button>
              {confirmId === f.id ? (
                <span className="flex items-center gap-1 text-xs">
                  <button type="button" onClick={() => remove(f.id)} disabled={pending} className="rounded-md bg-red-600 px-2.5 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50">Eliminar</button>
                  <button type="button" onClick={() => setConfirmId(null)} className="rounded-md border border-neutral-300 px-2.5 py-1 hover:bg-white">Cancelar</button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirmId(f.id)} aria-label={`Eliminar ${f.file_name}`} className="rounded-md p-1.5 text-neutral-500 hover:bg-red-50 hover:text-red-600">
                  <Trash2 className="size-4" />
                </button>
              )}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>

      {notice ? <p role="status" className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{notice}</p> : null}
      {error ? <p role="alert" className="mt-2 text-sm text-red-600">{error}</p> : null}
    </div>
  );
}
