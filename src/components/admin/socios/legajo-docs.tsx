"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Circle, ExternalLink, Trash2, X } from "lucide-react";
import { deleteMemberFile, getMemberFileUrl } from "@/app/admin/socios/extras-actions";
import { LEGAJO_DOCS, legajoChecklist, type LegajoDocKind } from "@/lib/socios/legajo";
import { MEMBER_FILE_LIMITS, type MemberFile } from "@/lib/socios/member-extras";
import { uploadMemberFile } from "@/lib/socios/upload-member-file";
import { formatBytes } from "@/lib/org/documents";
import { PreviewButton, useDocPreview } from "@/components/admin/ui/doc-preview";
import { FileUploadCard, matchesAccept } from "@/components/ui/file-upload-card";
import { useUploadItems } from "@/components/ui/use-upload-items";

const ACCEPT = Object.keys(MEMBER_FILE_LIMITS.types).join(",");

export type QueuedDocs = Partial<Record<LegajoDocKind, File>>;

/**
 * Documentos del legajo con «control» (agregado / falta). Con `memberId` sube al instante; sin él (alta) deja los archivos
 * en cola y el formulario los sube apenas se crea el socio.
 */
export type ExtraDocRow = { label: string; done: boolean; hint: string };

export function LegajoDocs({ memberId, files, queued, onQueue, only, extra = [] }: { memberId?: string; files: MemberFile[]; queued: QueuedDocs; onQueue: (kind: LegajoDocKind, file: File | null) => void; /** Solo estos documentos (por defecto, todos). */ only?: readonly LegajoDocKind[]; /** Filas de solo lectura (firmas que no son archivos subidos), al final de la lista. */ extra?: ExtraDocRow[] }) {
  const router = useRouter();
  const up = useUploadItems();
  const preview = useDocPreview();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [owner, setOwner] = useState<Record<string, LegajoDocKind>>({});
  const done = (k: LegajoDocKind) => files.some((f) => f.kind === k) || Boolean(queued[k]);
  const docs = LEGAJO_DOCS.filter((d) => !only || only.includes(d.kind));
  const total = docs.filter((d) => done(d.kind)).length + extra.filter((e) => e.done).length;
  const count = docs.length + extra.length;
  const check = legajoChecklist(files);

  function pick(kind: LegajoDocKind, picked: File[]) {
    const file = picked[0];
    if (!file) return;
    setError(null);
    if (!matchesAccept(file, ACCEPT)) return setError("Ese formato no se acepta. Subí un PDF, JPG, PNG o WebP.");
    if (!memberId) return onQueue(kind, file);
    const id = up.add(file, { progress: 10 });
    setOwner((o) => ({ ...o, [id]: kind }));
    start(async () => {
      const res = await uploadMemberFile(memberId, file, kind, (progress, message) => up.patch(id, { progress, message }));
      if (!res.ok) return up.patch(id, { status: "error", errorMessage: res.error });
      up.patch(id, { status: "completed", progress: 100, message: undefined });
      setTimeout(() => up.remove(id), 1500);
      router.refresh();
    });
  }

  function open(fileId: string) {
    start(async () => {
      const res = await getMemberFileUrl(memberId ?? "", fileId);
      if (res.ok && res.url) window.open(res.url, "_blank", "noopener,noreferrer");
      else setError(res.error ?? "No se pudo abrir.");
    });
  }

  function remove(fileId: string) {
    start(async () => {
      const res = await deleteMemberFile(memberId ?? "", fileId);
      setConfirm(null);
      if (!res.ok) return setError("No se pudo eliminar.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-neutral-600">
        Control del legajo: <strong>{total} de {count}</strong> documentos agregados. {memberId ? "" : "Se suben al crear el socio."}
      </p>
      <ul className="space-y-3">
        {docs.map((d) => {
          const file = files.find((f) => f.kind === d.kind);
          const q = queued[d.kind];
          return (
            <li key={d.kind} className="rounded-xl border border-neutral-200 p-3">
              <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                {check.find((c) => c.kind === d.kind)?.done || q ? <CheckCircle2 className="size-4 text-emerald-600" aria-hidden /> : <Circle className="size-4 text-neutral-300" aria-hidden />}
                {d.label}
                <span className={`ml-auto rounded-full px-2 py-0.5 text-xs ${file || q ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{file || q ? "Agregado" : "Falta"}</span>
              </div>
              {file ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{file.name} <span className="text-xs text-neutral-500">· {formatBytes(file.size)}</span></span>
                  <button type="button" onClick={() => open(file.id)} disabled={pending} className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-white disabled:opacity-50"><ExternalLink className="size-3.5" /> Ver</button>
                  {confirm === file.id ? (
                    <span className="flex items-center gap-1 text-xs">
                      <button type="button" onClick={() => remove(file.id)} disabled={pending} className="rounded-md bg-red-600 px-2.5 py-1 font-medium text-white disabled:opacity-50">Eliminar</button>
                      <button type="button" onClick={() => setConfirm(null)} className="rounded-md border border-neutral-300 px-2.5 py-1">Cancelar</button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setConfirm(file.id)} aria-label={`Eliminar ${d.label}`} className="rounded-md p-1.5 text-neutral-500 hover:bg-red-50 hover:text-red-600"><Trash2 className="size-4" /></button>
                  )}
                </div>
              ) : q ? (
                <div className="flex items-center gap-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{q.name} <span className="text-xs text-neutral-500">· {formatBytes(q.size)}</span></span>
                  <PreviewButton onClick={() => preview.open([{ name: q.name, mime: q.type, file: q }])} />
                  <button type="button" onClick={() => onQueue(d.kind, null)} aria-label={`Quitar ${q.name}`} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-200"><X className="size-4" /></button>
                </div>
              ) : (
                <FileUploadCard
                  compact
                  maxFiles={1}
                  ariaLabel={`Adjuntar ${d.label}`}
                  dropLabel="Elegí un archivo o arrastralo acá."
                  hint={`PDF, JPG, PNG o WebP. Hasta ${MEMBER_FILE_LIMITS.maxBytes / 1024 / 1024} MB: si pesa más se comprime solo.`}
                  accept={ACCEPT}
                  disabled={pending}
                  files={up.items.filter((i) => owner[i.id] === d.kind)}
                  onFilesChange={(f) => pick(d.kind, f)}
                  onFileRemove={up.remove}
                />
              )}
            </li>
          );
        })}
        {extra.map((e) => (
          <li key={e.label} className="rounded-xl border border-neutral-200 p-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              {e.done ? <CheckCircle2 className="size-4 text-emerald-600" aria-hidden /> : <Circle className="size-4 text-neutral-300" aria-hidden />}
              {e.label}
              <span className={`ml-auto rounded-full px-2 py-0.5 text-xs ${e.done ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{e.done ? "Firmada" : "Falta"}</span>
            </div>
            {e.done ? null : <p className="mt-1 text-xs text-neutral-500">{e.hint}</p>}
          </li>
        ))}
      </ul>
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      {preview.node}
    </div>
  );
}
