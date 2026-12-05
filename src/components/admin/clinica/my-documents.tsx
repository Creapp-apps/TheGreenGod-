"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { ExternalLink, FileText } from "lucide-react";
import { addMyDocument, getMyDocumentUrl, removeMyDocument, setMyDocumentExpiry } from "@/app/admin/configuracion/actions";
import { FileUploadCard, matchesAccept } from "@/components/ui/file-upload-card";
import { useUploadItems } from "@/components/ui/use-upload-items";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { HoldToConfirmButton } from "@/components/admin/ui/hold-to-confirm-button";
import { DOCTOR_DOC_MAX, DOCTOR_DOC_MAX_BYTES, DOCTOR_DOC_MIMES, DOCTOR_DOC_TYPES, type DoctorDoc, type DocType } from "@/lib/clinica/doctor-profile";
import { cn } from "@/lib/utils";
import { clinicaError, fmtDay, labelCls } from "./messages";

const ACCEPT = DOCTOR_DOC_MIMES.join(",");
const MB = DOCTOR_DOC_MAX_BYTES / 1024 / 1024;
const size = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

function DocCard({ def, files, today }: { def: DocType; files: DoctorDoc[]; today: string }) {
  const router = useRouter();
  const up = useUploadItems();
  const [expires, setExpires] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const has = files.length > 0;

  function upload(file: File | undefined) {
    if (!file) return;
    setError(null);
    up.clear();
    if (!matchesAccept(file, ACCEPT)) return void up.add(file, { status: "error", errorMessage: "Ese formato no se acepta. Subí un PDF, JPG, PNG o WebP." });
    if (file.size > DOCTOR_DOC_MAX_BYTES) return void up.add(file, { status: "error", errorMessage: `El archivo pesa más de ${MB} MB.` });
    const id = up.add(file, { progress: 35 });
    const form = new FormData();
    form.set("type", def.key);
    form.set("file", file);
    if (expires) form.set("expires_on", expires);
    start(async () => {
      const res = await addMyDocument(form);
      if (!res.ok) return up.patch(id, { status: "error", errorMessage: clinicaError(res.error) });
      up.patch(id, { status: "completed", progress: 100 });
      setTimeout(() => up.remove(id), 2000);
      setExpires("");
      router.refresh();
    });
  }
  const open = (id: string) =>
    start(async () => {
      const r = await getMyDocumentUrl(id);
      if (r.ok) window.open(r.url, "_blank", "noopener,noreferrer");
      else setError(clinicaError(r.error));
    });
  const remove = (id: string) =>
    start(async () => {
      const r = await removeMyDocument(id);
      if (r.ok) router.refresh();
      else setError(clinicaError(r.error));
    });
  const reschedule = (id: string, v: string) =>
    start(async () => {
      const r = await setMyDocumentExpiry(id, v || null);
      if (r.ok) router.refresh();
      else setError(clinicaError(r.error));
    });

  return (
    <div className={cn("rounded-2xl border bg-white p-4 shadow-sm transition-colors duration-300", has || !def.required ? "border-neutral-200/70" : "border-red-200")}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">{def.title}</h3>
        <span className={cn("rounded px-2 py-0.5 text-xs font-medium", has ? "bg-emerald-50 text-emerald-800" : def.required ? "bg-red-50 text-red-700" : "bg-neutral-100 text-neutral-600")}>
          {has ? "Cargado" : def.required ? "Falta" : "Opcional"}
        </span>
      </div>
      <p className="mt-0.5 text-sm text-neutral-500">{def.description}</p>

      {files.length < DOCTOR_DOC_MAX ? (
        <div className="mt-3 space-y-2">
          {def.expires && (
            <div className="max-w-xs">
              <span className={labelCls}>Vence el (opcional)</span>
              <DatePicker value={expires} onChange={setExpires} aria-label={`Vencimiento: ${def.title}`} />
            </div>
          )}
          <FileUploadCard
            compact
            ariaLabel={`${has ? "Agregar otro archivo" : "Subir archivo"}: ${def.title}`}
            dropLabel={has ? "Elegí otro archivo o arrastralo acá." : "Elegí un archivo o arrastralo acá."}
            hint={`PDF, JPG, PNG o WebP, hasta ${MB} MB.`}
            accept={ACCEPT}
            disabled={pending}
            files={up.items}
            onFilesChange={(fs) => upload(fs[0])}
            onFileRemove={up.remove}
          />
        </div>
      ) : (
        <p className="mt-3 text-xs text-neutral-500">Llegaste al máximo de {DOCTOR_DOC_MAX} archivos para este documento.</p>
      )}

      <AnimatePresence initial={false}>
        {files.map((f) => {
          const vencido = !!f.expires_on && f.expires_on < today;
          return (
            <motion.div key={f.id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.25, ease: "easeOut" }} className="overflow-hidden">
              <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-neutral-50 px-3 py-2">
                <FileText className="size-4 shrink-0 text-neutral-500" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{f.name}</p>
                  <p className="text-xs text-neutral-500">
                    {size(f.size)} · cargado el {fmtDay(f.uploaded_at.slice(0, 10))}
                    {f.expires_on && <span className={vencido ? " font-medium text-red-700" : ""}> · {vencido ? "venció" : "vence"} el {fmtDay(f.expires_on)}</span>}
                  </p>
                </div>
                {def.expires && (
                  <div className="w-40">
                    <DatePicker value={f.expires_on ?? ""} onChange={(v) => reschedule(f.id, v)} aria-label={`Cambiar vencimiento de ${f.name}`} />
                  </div>
                )}
                <button type="button" onClick={() => open(f.id)} disabled={pending} className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium hover:bg-neutral-50 disabled:opacity-50">
                  <ExternalLink className="size-3.5" aria-hidden="true" /> Ver
                </button>
                <HoldToConfirmButton label="Eliminar" pending={pending} onConfirm={() => remove(f.id)} />
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

export function MyDocuments({ documents, today }: { documents: DoctorDoc[]; today: string }) {
  return (
    <MotionConfig reducedMotion="user">
      <ul className="space-y-3">
        {DOCTOR_DOC_TYPES.map((d, i) => (
          <li key={d.key} className="tgg-rise" style={{ "--d": `${Math.min(i, 10) * 0.04}s` } as React.CSSProperties}>
            <DocCard def={d} files={documents.filter((f) => f.type === d.key)} today={today} />
          </li>
        ))}
      </ul>
    </MotionConfig>
  );
}
