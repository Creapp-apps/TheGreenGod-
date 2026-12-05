"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { AlertTriangle, CheckCircle2, ExternalLink, FileText, Trash2 } from "lucide-react";
import { deleteOrgDocument, getOrgDocumentUrl, uploadOrgDocument, type OrgDocFile } from "@/app/admin/ajustes/documentos/actions";
import { DOC_LIMITS, ORG_DOCS, formatBytes, missingDocs } from "@/lib/org/documents";
import { cn } from "@/lib/utils";
import { FileUploadCard, matchesAccept } from "@/components/ui/file-upload-card";
import { useUploadItems } from "@/components/ui/use-upload-items";

const fmtDate = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
const ACCEPT = Object.keys(DOC_LIMITS.types).join(",");
const MAX_MB = DOC_LIMITS.maxBytes / 1024 / 1024;

export function DocumentsManager({ files }: { files: OrgDocFile[] }) {
  const byKey = new Map<string, OrgDocFile[]>();
  for (const f of files) byKey.set(f.doc_key, [...(byKey.get(f.doc_key) ?? []), f]);
  const missing = missingDocs(files.map((f) => f.doc_key));
  const done = ORG_DOCS.length - missing.length;
  const complete = missing.length === 0;

  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-4">
        {/* Estado general: alerta mientras falte algún documento */}
        <div
          role={complete ? "status" : "alert"}
          className={cn("rounded-xl border p-4", complete ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50")}
        >
          <div className="flex items-start gap-3">
            {complete ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-700" /> : <AlertTriangle className="tgg-breathe mt-0.5 size-5 shrink-0 text-red-600" />}
            <div className="min-w-0 flex-1">
              <p className={cn("text-sm font-semibold", complete ? "text-emerald-900" : "text-red-800")}>
                {complete ? "Documentación completa" : `Documentación incompleta: faltan ${missing.length} de ${ORG_DOCS.length} documentos`}
              </p>
              <p className={cn("text-sm", complete ? "text-emerald-800" : "text-red-700")}>
                {complete
                  ? "Están cargados todos los documentos de la ONG."
                  : "El panel mantiene esta alerta hasta que estén cargados todos los documentos."}
              </p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/70" aria-hidden>
                <motion.div
                  className={cn("h-full rounded-full", complete ? "bg-emerald-600" : "bg-red-500")}
                  initial={{ width: 0 }}
                  animate={{ width: `${(done / ORG_DOCS.length) * 100}%` }}
                  transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                />
              </div>
              <p className="mt-1 text-xs tabular-nums text-neutral-600">{done} de {ORG_DOCS.length} cargados</p>
            </div>
          </div>
        </div>

        <p className="text-xs text-neutral-500">
          Lista inicial de documentos: se va a ajustar con la documentación exacta. Formatos: PDF, JPG, PNG o WebP, hasta 10 MB cada uno.
          Podés subir hasta {DOC_LIMITS.maxFilesPerDoc} archivos por documento (por ejemplo, frente y dorso).
        </p>

        <ul className="space-y-3">
          {ORG_DOCS.map((d, i) => (
            <li key={d.key} className="tgg-rise" style={{ "--d": `${Math.min(i, 10) * 0.04}s` } as React.CSSProperties}>
              <DocCard def={d} files={byKey.get(d.key) ?? []} />
            </li>
          ))}
        </ul>
      </div>
    </MotionConfig>
  );
}

function DocCard({ def, files }: { def: (typeof ORG_DOCS)[number]; files: OrgDocFile[] }) {
  const router = useRouter();
  const up = useUploadItems();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const has = files.length > 0;

  function upload(file: File | undefined) {
    if (!file) return;
    setError(null);
    // Un solo archivo en vuelo por documento: el anterior (listo o con error) se descarta.
    up.clear();
    if (!matchesAccept(file, ACCEPT)) {
      up.add(file, { status: "error", errorMessage: "Ese formato no se acepta. Subí un PDF, JPG, PNG o WebP." });
      return;
    }
    if (file.size > DOC_LIMITS.maxBytes) {
      up.add(file, { status: "error", errorMessage: `El archivo pesa más de ${MAX_MB} MB.` });
      return;
    }
    const id = up.add(file, { progress: 35 });
    const form = new FormData();
    form.set("doc_key", def.key);
    form.set("file", file);
    start(async () => {
      const res = await uploadOrgDocument(form);
      if (!res.ok) return up.patch(id, { status: "error", errorMessage: res.error ?? "No se pudo subir." });
      up.patch(id, { status: "completed", progress: 100 });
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
    <div className={cn("rounded-xl border bg-white p-4 transition-colors duration-300", has ? "border-neutral-200" : "border-red-200")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{def.title}</h3>
            <span className={cn("rounded px-2 py-0.5 text-xs font-medium", has ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700")}>
              {has ? "Cargado" : "Falta"}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-neutral-500">{def.description}</p>
        </div>
      </div>

      {files.length < DOC_LIMITS.maxFilesPerDoc ? (
        <FileUploadCard
          compact
          className="mt-3"
          ariaLabel={`${has ? "Agregar otro archivo" : "Subir archivo"}: ${def.title}`}
          dropLabel={has ? "Elegí otro archivo o arrastralo acá." : "Elegí un archivo o arrastralo acá."}
          hint={`PDF, JPG, PNG o WebP, hasta ${MAX_MB} MB.`}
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

      {error ? <p role="alert" className="mt-2 text-sm text-red-600">{error}</p> : null}
    </div>
  );
}
