"use client";

import { BlockingToast } from "@/components/admin/blocking-toast";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, RotateCw, Sparkles, X } from "lucide-react";
import { analizarCredencial } from "@/app/admin/socios/credential-actions";
import { analizarDni } from "@/app/admin/socios/dni-actions";
import { cropPortrait, rotateImageFile } from "@/lib/files/crop-portrait";
import { PreviewButton, useDocPreview, useObjectUrl, type PreviewItem } from "@/components/admin/ui/doc-preview";
import { getMemberFileUrl } from "@/app/admin/socios/extras-actions";
import type { DniData } from "@/lib/socios/dni-check";
import type { CredentialData } from "@/lib/socios/credential-check";
import type { Conflict, DocObservation, Observed } from "@/lib/socios/cross-check";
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
  no_legible: "No pudimos leer datos de la credencial. Probá con una foto más nítida o subí también el dorso.",
  sin_ia: "La verificación con IA no está disponible ahora. Cargá los datos a mano.",
  fallo: "No pudimos analizar la credencial. Probá de nuevo.",
};
const LABELS: Record<string, string> = { tramite: "N° de trámite", modalidad: "modalidad", emision: "emisión", vencimiento: "vencimiento", plantas_cantidad: "plantas" };

/** Documento que viene de la solicitud (todavía no es del socio): su `path` es el enlace para verlo. */
const isLeadFile = (f: MemberFile) => f.id.startsWith("lead:");

type Common = { memberId?: string; files: MemberFile[]; queued: QueuedDocs; onQueue: (kind: LegajoDocKind, file: File | null) => void };

/** Guarda el archivo: en cola si el socio todavía no existe, o directo a su ficha (reemplaza al anterior del mismo tipo). */
async function keep(c: Common, kind: LegajoDocKind, file: File): Promise<string | null> {
  if (!c.memberId) return c.onQueue(kind, file), null;
  // Un documento que viene de la solicitud todavía no es del socio: pasa al legajo al guardarlo.
  if (c.files.some((f) => f.kind === kind && isLeadFile(f))) return null;
  const res = await uploadMemberFile(c.memberId, file, kind);
  return res.ok ? null : res.error;
}

/** Documento de hasta dos archivos (frente y dorso, o ambas caras juntas) que se lee con IA y se guarda en el legajo. */
function MultiDocUpload({
  kinds,
  ariaLabel,
  dropLabel,
  hint,
  busyMessage,
  doneText,
  run,
  ...c
}: Common & {
  kinds: [LegajoDocKind, LegajoDocKind];
  ariaLabel: string;
  dropLabel: string;
  hint: string;
  busyMessage: string;
  doneText: string;
  /** Recibe los archivos (ya achicados) y devuelve el error a mostrar, o lo que se completó. Rechazar = no se guarda nada. */
  run: (fd: FormData, picked: File[]) => Promise<{ error?: string; loaded?: string[] }>;
}) {
  const router = useRouter();
  const up = useUploadItems();
  const [busy, start] = useTransition();
  const [loaded, setLoaded] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const preview = useDocPreview();
  const hasQueued = Boolean(c.queued[kinds[0]] || c.queued[kinds[1]]);
  const hasSaved = c.files.some((f) => kinds.includes(f.kind as LegajoDocKind));
  const queuedItems: PreviewItem[] = kinds.flatMap((k) => (c.queued[k] ? [{ name: c.queued[k]!.name, mime: c.queued[k]!.type, file: c.queued[k]! }] : []));

  function pick(picked: File[]) {
    if (picked.length === 0) return;
    setError(null);
    setLoaded([]);
    if (picked.some((f) => !matchesAccept(f, ACCEPT))) return setError("Ese formato no se acepta. Subí un PDF, JPG, PNG o WebP.");
    const ids = picked.map((f) => up.add(f, { progress: 15, message: busyMessage }));
    const fail = (msg: string) => {
      ids.forEach((id) => up.patch(id, { status: "error", errorMessage: msg }));
      setError(msg);
    };
    start(async () => {
      try {
        const fd = new FormData();
        for (const f of picked) fd.append("file", (await compressForUpload(f, ANALYSIS_MAX)).file);
        ids.forEach((id) => up.patch(id, { progress: 50 }));
        const res = await run(fd, picked);
        if (res.error) return fail(res.error);
        setLoaded(res.loaded ?? []);
        for (const [i, f] of picked.entries()) {
          const err = await keep(c, kinds[i], f);
          if (err) setError(err);
        }
        ids.forEach((id) => up.patch(id, { status: "completed", progress: 100, message: undefined }));
        setTimeout(() => ids.forEach(up.remove), 1500);
        if (c.memberId) router.refresh();
      } catch (err) {
        fail(err instanceof UploadCompressError ? err.message : "No pudimos analizar el archivo. Probá de nuevo.");
      }
    });
  }

  return (
    <div className="space-y-2">
      <BlockingToast open={busy} title={busyMessage} hint="Esperá un momento: no cierres ni avances hasta que termine." />
      {hasQueued ? (
        <ul className="space-y-1.5">
          {kinds.map((k) => {
            const f = c.queued[k];
            return f ? (
              <li key={k} className="flex items-center gap-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm">
                <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{f.name} <span className="text-xs text-neutral-500">· {formatBytes(f.size)}</span></span>
                <PreviewButton onClick={() => preview.open(queuedItems, Math.max(0, queuedItems.findIndex((q) => q.file === f)))} />
                <button type="button" onClick={() => { kinds.forEach((x) => c.onQueue(x, null)); setLoaded([]); }} aria-label={`Quitar ${f.name}`} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-200"><X className="size-4" /></button>
              </li>
            ) : null;
          })}
        </ul>
      ) : (
        <FileUploadCard compact multiple maxFiles={2} ariaLabel={ariaLabel} dropLabel={dropLabel} hint={hint} accept={ACCEPT} disabled={busy} files={up.items} onFilesChange={pick} onFileRemove={up.remove} />
      )}
      {hasSaved && !hasQueued ? (
        <>
          <ul className="space-y-1.5">
            {c.files.filter((f) => kinds.includes(f.kind as LegajoDocKind)).map((f) => (
              <li key={f.id} className="flex items-center gap-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm">
                <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <PreviewButton onClick={() => preview.open([{ name: f.name, mime: f.mime, load: async () => { if (isLeadFile(f)) return f.path; const r = await getMemberFileUrl(c.memberId ?? "", f.id); return r.ok ? r.url ?? null : null; } }])} />
              </li>
            ))}
          </ul>
          <p className="text-xs text-neutral-500">{c.files.some(isLeadFile) ? "Ya está cargado en la solicitud y pasa al legajo al guardarlo. Subir otro solo vuelve a leer los datos." : "Ya está en los documentos de este socio. Si subís otro, lo reemplaza. Si subís uno solo, el dorso anterior queda: eliminalo en el paso Documentos si ya no vale."}</p>
        </>
      ) : null}
      {loaded.length > 0 ? <p className="flex items-start gap-1.5 text-sm text-emerald-700"><Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden /> {doneText} Se completó: {loaded.join(", ")}. Revisá los datos y los avisos de verificación{c.memberId ? " y guardá el formulario para que queden en el legajo" : ""}.</p> : null}
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      {preview.node}
    </div>
  );
}

/** Credencial REPROCANN: se analiza con IA, se rechaza lo que no es una credencial y se completan los datos del legajo. */
export function CredencialUpload({ expected, onDatos, ...c }: Common & { expected: () => { nombre: string; apellido: string; dni: string }; onDatos: (d: CredentialData, observado: Observed, alertas?: Conflict[]) => void }) {
  return (
    <MultiDocUpload
      {...c}
      kinds={["credencial", "credencial_dorso"]}
      ariaLabel="Adjuntar la credencial REPROCANN"
      dropLabel="Subí la credencial REPROCANN del paciente."
      hint="Un archivo con las dos caras, o el frente y el dorso juntos. PDF, JPG, PNG o WebP. Se lee con IA y se completan los datos."
      busyMessage="Analizando la credencial con IA…"
      doneText="Credencial leída."
      run={async (fd) => {
        const e = expected();
        fd.set("nombre", e.nombre);
        fd.set("apellido", e.apellido);
        fd.set("dni", e.dni);
        const res = await analizarCredencial(fd);
        if (!res.ok) return { error: res.detalle ?? ERRORS[res.error] ?? ERRORS.fallo };
        onDatos(res.datos, res.observado, res.alertas);
        return { loaded: Object.keys(res.datos).map((k) => LABELS[k] ?? k) };
      }}
    />
  );
}

const DNI_ERRORS: Record<string, string> = {
  no_es_dni: "Ese archivo no parece un DNI argentino. Subí la foto del DNI del paciente (frente y dorso).",
  no_legible: "No pudimos leer el DNI. Sacá la foto de nuevo con buena luz, sin reflejos y con toda la tarjeta a la vista.",
  sin_ia: "La verificación con IA no está disponible ahora. Cargá los datos a mano.",
  fallo: "No pudimos analizar el DNI. Probá de nuevo.",
};
const DNI_LABELS: Record<string, string> = { dni: "DNI", nacimiento: "fecha de nacimiento", sexo: "sexo", nacionalidad: "nacionalidad" };

/** Vista previa de la foto de legajo recortada del DNI. */
function FotoLegajo({ file, onRemove, onReplace }: { file: File; onRemove: () => void; onReplace: (f: File) => void }) {
  const preview = useDocPreview();
  const url = useObjectUrl(file);
  return (
    <div className="flex items-center gap-3 rounded-lg bg-neutral-50 px-3 py-2 text-sm">
      {/* eslint-disable-next-line @next/next/no-img-element -- vista previa de un archivo local (blob) */}
      {url ? <img src={url} alt="Foto del legajo" className="size-14 rounded-md object-cover" /> : <div className="size-14 rounded-md bg-neutral-200" />}
      <div className="min-w-0 flex-1">
        <p className="font-medium">Foto del legajo</p>
        <p className="text-xs text-neutral-500">Recortada del DNI. Si no se ve bien, pedile otra foto al paciente y subila en Documentos.</p>
      </div>
      <PreviewButton onClick={() => preview.open([{ name: "Foto del legajo", mime: file.type, file }])} />
      <button type="button" onClick={() => void rotateImageFile(file, 90).then(onReplace, () => undefined)} aria-label="Girar la foto del legajo" className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-200"><RotateCw className="size-4" /></button>
      <button type="button" onClick={onRemove} aria-label="Quitar la foto del legajo" className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-200"><X className="size-4" /></button>
      {preview.node}
    </div>
  );
}

/** DNI del paciente (fotos de celular): lectura sensible; ante cualquier duda avisa en el panel de verificación. */
export function DniUpload({ onResult, ...c }: Common & { onResult: (d: DniData, o: DocObservation) => void }) {
  const foto = c.queued.foto_legajo;
  return (
    <div className="space-y-2">
      <MultiDocUpload
        {...c}
        kinds={["dni_frente", "dni_dorso"]}
        ariaLabel="Adjuntar el DNI del paciente"
        dropLabel="Subí las fotos del DNI del paciente."
        hint="Frente y dorso, o una foto con los dos lados. Fotos del celular sirven: con buena luz, sin reflejos y con toda la tarjeta a la vista."
        busyMessage="Leyendo el DNI con IA…"
        doneText="DNI leído."
        run={async (fd, picked) => {
          const res = await analizarDni(fd);
          if (!res.ok) return { error: ("detalle" in res && res.detalle) || DNI_ERRORS[res.error] || DNI_ERRORS.fallo };
          onResult(res.datos, { datos: res.observado, alertas: res.alertas });
          // El retrato se recorta del DNI y queda como foto del legajo. Si falla, no importa: se sube a mano en Documentos.
          if (res.foto && picked[res.foto.archivo] && !c.files.some((f) => f.kind === "foto_legajo")) {
            try {
              const crop = await cropPortrait(picked[res.foto.archivo], res.foto.caja, res.foto.rotacion);
              await keep(c, "foto_legajo", crop);
            } catch {
              /* sin foto de legajo automática */
            }
          }
          return { loaded: [...Object.keys(res.datos).map((k) => DNI_LABELS[k] ?? k), ...(res.observado.calle ? ["domicilio"] : [])] };
        }}
      />
      {foto ? <FotoLegajo file={foto} onRemove={() => c.onQueue("foto_legajo", null)} onReplace={(f) => c.onQueue("foto_legajo", f)} /> : null}
    </div>
  );
}

export type DocAnalysis = { error?: string; loaded?: string[] };

/** Un documento suelto del legajo (p. ej. el consentimiento firmado), con arrastrar y soltar y, si se pasa `analyze`, lectura con IA. */
export function DocDrop({ kind, label, analyze, ...c }: Common & { kind: LegajoDocKind; label: string; analyze?: (file: File) => Promise<DocAnalysis> }) {
  const router = useRouter();
  const up = useUploadItems();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string[]>([]);
  const preview = useDocPreview();
  const queued = c.queued[kind];
  const saved = c.files.find((f) => f.kind === kind);

  function pick(picked: File[]) {
    const file = picked[0];
    if (!file) return;
    setError(null);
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
      <BlockingToast open={busy && !!analyze} title="Leyendo el documento con IA…" hint="Esperá un momento: no cierres ni avances hasta que termine." />
      {shown && !busy ? (
        <div className="flex items-center gap-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm">
          <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{shown.name}</span>
          <PreviewButton
            onClick={() =>
              preview.open([
                queued
                  ? { name: queued.name, mime: queued.type, file: queued }
                  : { name: saved!.name, mime: saved!.mime, load: async () => { if (isLeadFile(saved!)) return saved!.path; const r = await getMemberFileUrl(c.memberId ?? "", saved!.id); return r.ok ? r.url ?? null : null; } },
              ])
            }
          />
          {queued ? <button type="button" onClick={() => { c.onQueue(kind, null); setLoaded([]); }} aria-label={`Quitar ${queued.name}`} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-200"><X className="size-4" /></button> : null}
        </div>
      ) : (
        <FileUploadCard compact maxFiles={1} ariaLabel={`Adjuntar ${label}`} dropLabel={`Subí el ${label}.`} hint={analyze ? "PDF, JPG, PNG o WebP. Se lee con IA y se completa la información clínica." : "PDF, JPG, PNG o WebP. Si pesa más de 10 MB se comprime solo."} accept={ACCEPT} disabled={busy} files={up.items} onFilesChange={pick} onFileRemove={up.remove} />
      )}
      {loaded.length > 0 ? <p className="flex items-start gap-1.5 text-sm text-emerald-700"><Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden /> Documento leído. Se completó: {loaded.join(", ")}. Revisá los datos y los avisos de verificación.</p> : null}
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      {preview.node}
    </div>
  );
}
