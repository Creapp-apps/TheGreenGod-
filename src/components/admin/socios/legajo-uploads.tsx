"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Sparkles, X } from "lucide-react";
import { analizarCredencial } from "@/app/admin/socios/credential-actions";
import type { CredentialData } from "@/lib/socios/credential-check";
import type { LegajoDocKind } from "@/lib/socios/legajo";
import { MEMBER_FILE_LIMITS, type MemberFile } from "@/lib/socios/member-extras";
import { uploadMemberFile } from "@/lib/socios/upload-member-file";
import { compressForUpload, UploadCompressError } from "@/lib/files/compress-upload";
import { formatBytes } from "@/lib/org/documents";
import { FileUploadCard, matchesAccept } from "@/components/ui/file-upload-card";
import { useUploadItems } from "@/components/ui/use-upload-items";
import type { QueuedDocs } from "./legajo-docs";

const ACCEPT = Object.keys(MEMBER_FILE_LIMITS.types).join(",");
const ANALYSIS_MAX = 4.5 * 1024 * 1024;

const ERRORS: Record<string, string> = {
  no_es_credencial: "Ese archivo no parece una credencial REPROCANN. Subí la credencial del paciente (frente, dorso o ambas caras).",
  dni_distinto: "La credencial es de otra persona: el DNI no coincide con el del legajo.",
  no_legible: "No pudimos leer datos de la credencial. Probá con una foto más nítida o subí también el dorso.",
  sin_ia: "La verificación con IA no está disponible ahora. Cargá los datos a mano.",
  fallo: "No pudimos analizar la credencial. Probá de nuevo.",
};
const LABELS: Record<string, string> = { tramite: "N° de trámite", modalidad: "modalidad", emision: "emisión", vencimiento: "vencimiento", plantas_cantidad: "plantas" };

type Common = { memberId?: string; files: MemberFile[]; queued: QueuedDocs; onQueue: (kind: LegajoDocKind, file: File | null) => void };

/** Guarda el archivo: en cola si el socio todavía no existe, o directo a su ficha si ya existe y ese documento falta. */
async function keep(c: Common, kind: LegajoDocKind, file: File): Promise<string | null> {
  if (!c.memberId) return c.onQueue(kind, file), null;
  if (c.files.some((f) => f.kind === kind)) return null;
  const res = await uploadMemberFile(c.memberId, file, kind);
  return res.ok ? null : res.error;
}

/** Credencial REPROCANN: se analiza con IA, se rechaza lo que no es una credencial del paciente y se completan los datos del legajo. */
export function CredencialUpload(c: Common & { expected: () => { nombre: string; apellido: string; dni: string }; onDatos: (d: CredentialData) => void }) {
  const router = useRouter();
  const up = useUploadItems();
  const [busy, start] = useTransition();
  const [avisos, setAvisos] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const hasQueued = Boolean(c.queued.credencial || c.queued.credencial_dorso);
  const hasSaved = c.files.some((f) => f.kind === "credencial" || f.kind === "credencial_dorso");

  function pick(picked: File[]) {
    if (picked.length === 0) return;
    setError(null);
    setAvisos([]);
    setLoaded([]);
    if (picked.some((f) => !matchesAccept(f, ACCEPT))) return setError("Ese formato no se acepta. Subí un PDF, JPG, PNG o WebP.");
    const ids = picked.map((f) => up.add(f, { progress: 15, message: "Analizando la credencial con IA…" }));
    const fail = (msg: string) => {
      ids.forEach((id) => up.patch(id, { status: "error", errorMessage: msg }));
      setError(msg);
    };
    start(async () => {
      try {
        const fd = new FormData();
        for (const f of picked) fd.append("file", (await compressForUpload(f, ANALYSIS_MAX)).file);
        const e = c.expected();
        fd.set("nombre", e.nombre);
        fd.set("apellido", e.apellido);
        fd.set("dni", e.dni);
        ids.forEach((id) => up.patch(id, { progress: 50 }));
        const res = await analizarCredencial(fd);
        if (!res.ok) return fail(res.detalle ?? ERRORS[res.error] ?? ERRORS.fallo);
        c.onDatos(res.datos);
        setAvisos(res.avisos);
        setLoaded(Object.keys(res.datos).map((k) => LABELS[k] ?? k));
        const kinds: LegajoDocKind[] = ["credencial", "credencial_dorso"];
        for (const [i, f] of picked.entries()) {
          const err = await keep(c, kinds[i], f);
          if (err) setError(err);
        }
        ids.forEach((id) => up.patch(id, { status: "completed", progress: 100, message: undefined }));
        setTimeout(() => ids.forEach(up.remove), 1500);
        if (c.memberId) router.refresh();
      } catch (err) {
        fail(err instanceof UploadCompressError ? err.message : ERRORS.fallo);
      }
    });
  }

  return (
    <div className="space-y-2">
      {hasQueued ? (
        <ul className="space-y-1.5">
          {(["credencial", "credencial_dorso"] as const).map((k) => {
            const f = c.queued[k];
            return f ? (
              <li key={k} className="flex items-center gap-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm">
                <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{f.name} <span className="text-xs text-neutral-500">· {formatBytes(f.size)}</span></span>
                <button type="button" onClick={() => { c.onQueue("credencial", null); c.onQueue("credencial_dorso", null); setLoaded([]); setAvisos([]); }} aria-label={`Quitar ${f.name}`} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-200"><X className="size-4" /></button>
              </li>
            ) : null;
          })}
        </ul>
      ) : (
        <FileUploadCard
          compact
          multiple
          maxFiles={2}
          ariaLabel="Adjuntar la credencial REPROCANN"
          dropLabel="Subí la credencial REPROCANN del paciente."
          hint="Un archivo con las dos caras, o el frente y el dorso juntos. PDF, JPG, PNG o WebP. Se lee con IA y se completan los datos."
          accept={ACCEPT}
          disabled={busy}
          files={up.items}
          onFilesChange={pick}
          onFileRemove={up.remove}
        />
      )}
      {hasSaved && !hasQueued ? <p className="text-xs text-neutral-500">La credencial ya está en los documentos de este socio. Subir otra solo vuelve a leer los datos.</p> : null}
      {loaded.length > 0 ? (
        <p className="flex items-start gap-1.5 text-sm text-emerald-700"><Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden /> Credencial verificada. Se completó: {loaded.join(", ")}. Revisá los datos antes de seguir.</p>
      ) : null}
      {avisos.map((a) => <p key={a} role="status" className="text-sm text-amber-700">{a}</p>)}
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
    </div>
  );
}

export type DocAnalysis = { error?: string; avisos?: string[]; loaded?: string[] };

/** Un documento suelto del legajo (p. ej. el consentimiento firmado), con arrastrar y soltar y, si se pasa `analyze`, lectura con IA. */
export function DocDrop({ kind, label, analyze, ...c }: Common & { kind: LegajoDocKind; label: string; analyze?: (file: File) => Promise<DocAnalysis> }) {
  const router = useRouter();
  const up = useUploadItems();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<string[]>([]);
  const queued = c.queued[kind];
  const saved = c.files.find((f) => f.kind === kind);

  function pick(picked: File[]) {
    const file = picked[0];
    if (!file) return;
    setError(null);
    setAvisos([]);
    setLoaded([]);
    if (!matchesAccept(file, ACCEPT)) return setError("Ese formato no se acepta. Subí un PDF, JPG, PNG o WebP.");
    if (!analyze && !c.memberId) return c.onQueue(kind, file);
    const id = up.add(file, { progress: 10, message: analyze ? "Leyendo el documento con IA…" : undefined });
    start(async () => {
      if (analyze) {
        const r = await analyze(file);
        if (r.error) {
          up.patch(id, { status: "error", errorMessage: r.error });
          return setError(r.error);
        }
        setAvisos(r.avisos ?? []);
        setLoaded(r.loaded ?? []);
        up.patch(id, { progress: 70 });
      }
      if (!c.memberId) {
        c.onQueue(kind, file);
        return up.remove(id);
      }
      const res = await uploadMemberFile(c.memberId, file, kind, (progress, message) => up.patch(id, { progress, message }));
      if (!res.ok) return up.patch(id, { status: "error", errorMessage: res.error });
      up.patch(id, { status: "completed", progress: 100, message: undefined });
      setTimeout(() => up.remove(id), 1500);
      router.refresh();
    });
  }

  const shown = saved ? { name: saved.name } : queued ? { name: queued.name } : null;
  return (
    <div className="space-y-2">
      {shown && !busy ? (
        <div className="flex items-center gap-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm">
          <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{shown.name}</span>
          {queued ? <button type="button" onClick={() => { c.onQueue(kind, null); setLoaded([]); setAvisos([]); }} aria-label={`Quitar ${queued.name}`} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-200"><X className="size-4" /></button> : null}
        </div>
      ) : (
        <FileUploadCard compact maxFiles={1} ariaLabel={`Adjuntar ${label}`} dropLabel={`Subí el ${label}.`} hint={analyze ? "PDF, JPG, PNG o WebP. Se lee con IA y se completa la información clínica." : "PDF, JPG, PNG o WebP. Si pesa más de 10 MB se comprime solo."} accept={ACCEPT} disabled={busy} files={up.items} onFilesChange={pick} onFileRemove={up.remove} />
      )}
      {loaded.length > 0 ? <p className="flex items-start gap-1.5 text-sm text-emerald-700"><Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden /> Documento verificado. Se completó: {loaded.join(", ")}. Revisá los datos antes de seguir.</p> : null}
      {avisos.map((a) => <p key={a} role="status" className="text-sm text-amber-700">{a}</p>)}
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
    </div>
  );
}
