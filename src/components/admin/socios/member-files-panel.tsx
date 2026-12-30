"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { ExternalLink, FileText, Trash2 } from "lucide-react";
import { confirmMemberFileUpload, deleteMemberFile, getMemberFileUrl, prepareMemberFileUpload } from "@/app/admin/socios/extras-actions";
import { MEMBER_FILE_LIMITS, type MemberFile } from "@/lib/socios/member-extras";
import { uploadDirect } from "@/lib/files/direct-upload";
import { compressForUpload, UploadCompressError } from "@/lib/files/compress-upload";
import { formatBytes } from "@/lib/org/documents";
import { FileUploadCard, matchesAccept } from "@/components/ui/file-upload-card";
import { useUploadItems } from "@/components/ui/use-upload-items";

const fmtDate = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
const ACCEPT = Object.keys(MEMBER_FILE_LIMITS.types).join(",");
const MAX_MB = MEMBER_FILE_LIMITS.maxBytes / 1024 / 1024;

/** Archivos adjuntos de la ficha: zona de arrastrar y soltar con compresión automática y lista con ver / eliminar. */
export function MemberFilesPanel({ memberId, files, canWrite, legajoHref }: { memberId: string; files: MemberFile[]; canWrite: boolean; legajoHref?: string }) {
  const router = useRouter();
  const up = useUploadItems();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  function upload(picked: File[]) {
    setError(null);
    setNotice(null);
    for (const file of picked) {
      if (!matchesAccept(file, ACCEPT)) {
        up.add(file, { status: "error", errorMessage: "Ese formato no se acepta. Subí un PDF, JPG, PNG o WebP." });
        continue;
      }
      const id = up.add(file, { progress: 10 });
      start(async () => {
        let toSend = file;
        if (file.size > MEMBER_FILE_LIMITS.maxBytes) {
          up.patch(id, { progress: 20, message: "Comprimiendo para que entre en el límite…" });
          try {
            const res = await compressForUpload(file, MEMBER_FILE_LIMITS.maxBytes, undefined, (f) => up.patch(id, { progress: 20 + Math.round(f * 30) }));
          toSend = res.file;
          if (res.reduced) setNotice("Para que entre en 10 MB se redujo la resolución de las imágenes. Revisá que el documento se lea bien.");
          } catch (e) {
            return up.patch(id, { status: "error", errorMessage: e instanceof UploadCompressError ? e.message : "No se pudo comprimir el archivo." });
          }
        }
        up.patch(id, { progress: 55, message: "Subiendo…" });
        // El archivo va directo a Storage (no por la función: Vercel corta los pedidos de más de ~4,5 MB).
        const prep = await prepareMemberFileUpload({ member_id: memberId, mime: toSend.type, size: toSend.size });
        if (!prep.ok) return up.patch(id, { status: "error", errorMessage: prep.error });
        const sent = await uploadDirect("org-documents", prep.path, prep.token, toSend);
        if (!sent.ok) return up.patch(id, { status: "error", errorMessage: "No se pudo subir el archivo. Probá de nuevo." });
        up.patch(id, { progress: 90, message: "Guardando…" });
        const res = await confirmMemberFileUpload({ member_id: memberId, path: prep.path, name: toSend.name, mime: toSend.type });
        if (!res.ok) return up.patch(id, { status: "error", errorMessage: res.error ?? "No se pudo guardar." });
        up.patch(id, { status: "completed", progress: 100, message: undefined });
        setTimeout(() => up.remove(id), 2000);
        router.refresh();
      });
    }
  }

  function open(fileId: string) {
    setError(null);
    start(async () => {
      const res = await getMemberFileUrl(memberId, fileId);
      if (res.ok && res.url) window.open(res.url, "_blank", "noopener,noreferrer");
      else setError(res.error ?? "No se pudo abrir.");
    });
  }

  function remove(fileId: string) {
    setError(null);
    start(async () => {
      const res = await deleteMemberFile(memberId, fileId);
      setConfirmId(null);
      if (!res.ok) return setError("No se pudo eliminar.");
      router.refresh();
    });
  }

  return (
    <MotionConfig reducedMotion="user">
      <section aria-label="Archivos adjuntos" className="space-y-3">
        <div>
          <h2 className="text-base font-semibold">Archivos adjuntos</h2>
          <p className="text-sm text-neutral-500">Estudios, constancias, fotos del DNI… Solo los ve el equipo con acceso a esta ficha.</p>
          {legajoHref ? (
            <p className="mt-1 text-sm text-neutral-500">
              Lo que subís acá no se lee con IA ni cuenta para el legajo. DNI, credencial REPROCANN y consentimiento se cargan arriba, en «Documentación obligatoria» (o en{" "}
              <Link href={legajoHref} className="font-medium text-neutral-900 underline">Editar</Link>).
            </p>
          ) : null}
        </div>

        {canWrite ? (
          <FileUploadCard
            compact
            multiple
            maxFiles={5}
            ariaLabel="Adjuntar archivos a la ficha"
            dropLabel="Elegí archivos o arrastralos acá."
            hint={`PDF, JPG, PNG o WebP. Si pesa más de ${MAX_MB} MB se comprime solo.`}
            accept={ACCEPT}
            disabled={pending}
            files={up.items}
            onFilesChange={upload}
            onFileRemove={up.remove}
          />
        ) : null}

        {files.length === 0 ? <p className="text-sm italic text-neutral-500">Todavía no hay archivos adjuntos.</p> : null}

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
              <div className="flex flex-wrap items-center gap-3 rounded-lg bg-neutral-50 px-3 py-2">
                <FileText className="size-4 shrink-0 text-neutral-500" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{f.name}</p>
                  <p className="text-xs text-neutral-500">{formatBytes(f.size)} · cargado el {fmtDate.format(new Date(f.at))}</p>
                </div>
                <button type="button" onClick={() => open(f.id)} disabled={pending} className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-white disabled:opacity-50">
                  <ExternalLink className="size-3.5" /> Ver
                </button>
                {canWrite ? (
                  confirmId === f.id ? (
                    <span className="flex items-center gap-1 text-xs">
                      <button type="button" onClick={() => remove(f.id)} disabled={pending} className="rounded-md bg-red-600 px-2.5 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50">Eliminar</button>
                      <button type="button" onClick={() => setConfirmId(null)} className="rounded-md border border-neutral-300 px-2.5 py-1 hover:bg-white">Cancelar</button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setConfirmId(f.id)} aria-label={`Eliminar ${f.name}`} className="rounded-md p-1.5 text-neutral-500 hover:bg-red-50 hover:text-red-600">
                      <Trash2 className="size-4" />
                    </button>
                  )
                ) : null}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>

        {notice ? <p role="status" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{notice}</p> : null}
        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      </section>
    </MotionConfig>
  );
}
