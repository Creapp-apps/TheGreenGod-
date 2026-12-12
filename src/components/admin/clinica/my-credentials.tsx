"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, FileText, GraduationCap, Plus } from "lucide-react";
import { addMyCredential, getMyCredentialUrl, removeMyCredential } from "@/app/admin/configuracion/actions";
import { FileUploadCard, matchesAccept } from "@/components/ui/file-upload-card";
import { useUploadItems } from "@/components/ui/use-upload-items";
import { HoldToConfirmButton } from "@/components/admin/ui/hold-to-confirm-button";
import { DOCTOR_DOC_MAX_BYTES, DOCTOR_DOC_MIMES, type DoctorCredential } from "@/lib/clinica/doctor-profile";
import { clinicaError, ghostBtn, inputCls, labelCls, primaryBtn } from "./messages";

const ACCEPT = DOCTOR_DOC_MIMES.join(",");
const MB = DOCTOR_DOC_MAX_BYTES / 1024 / 1024;

function AddForm({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const up = useUploadItems();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [institution, setInstitution] = useState("");
  const [year, setYear] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function pick(f: File | undefined) {
    up.clear();
    setFile(null);
    if (!f) return;
    if (!matchesAccept(f, ACCEPT)) return void up.add(f, { status: "error", errorMessage: "Ese formato no se acepta. Subí un PDF, JPG, PNG o WebP." });
    if (f.size > DOCTOR_DOC_MAX_BYTES) return void up.add(f, { status: "error", errorMessage: `El archivo pesa más de ${MB} MB.` });
    up.add(f, { status: "completed", progress: 100 });
    setFile(f);
    // Si todavía no escribió el nombre, usa el del archivo como punto de partida.
    setTitle((t) => t || f.name.replace(/\.[^.]+$/, "").slice(0, 200));
  }

  function save() {
    setError(null);
    const form = new FormData();
    form.set("title", title);
    form.set("institution", institution);
    form.set("year", year);
    if (file) form.set("file", file);
    start(async () => {
      const res = await addMyCredential(form);
      if (!res.ok) return setError(clinicaError(res.error));
      router.refresh();
      onDone();
    });
  }

  return (
    // Va dentro del formulario de la ficha: Enter no debe guardar la ficha entera.
    <div
      className="space-y-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault();
      }}
    >
      <label className="block">
        <span className={labelCls}>Título o certificación</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={inputCls} placeholder="Ej.: Diplomatura en cannabis medicinal" autoFocus />
      </label>
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <label className="block">
          <span className={labelCls}>Institución (opcional)</span>
          <input value={institution} onChange={(e) => setInstitution(e.target.value)} maxLength={200} className={inputCls} />
        </label>
        <label className="block">
          <span className={labelCls}>Año (opcional)</span>
          <input value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" className={inputCls} />
        </label>
      </div>
      <div>
        <span className={labelCls}>Archivo del título (opcional)</span>
        <FileUploadCard
          compact
          ariaLabel="Subir el archivo del título o certificación"
          dropLabel="Elegí un archivo o arrastralo acá."
          hint={`PDF, JPG, PNG o WebP, hasta ${MB} MB.`}
          accept={ACCEPT}
          disabled={pending}
          files={up.items}
          onFilesChange={(fs) => pick(fs[0])}
          onFileRemove={() => {
            up.clear();
            setFile(null);
          }}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={pending || !title.trim()} className={primaryBtn}>
          Agregar
        </button>
        <button type="button" onClick={onDone} disabled={pending} className={ghostBtn}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** Títulos, diplomas y certificaciones: lista abierta con «+», cada ítem con datos escritos y/o un archivo. */
export function MyCredentials({ credentials }: { credentials: DoctorCredential[] }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const open = (id: string) =>
    start(async () => {
      const r = await getMyCredentialUrl(id);
      if (r.ok) window.open(r.url, "_blank", "noopener,noreferrer");
      else setError(clinicaError(r.error));
    });
  const remove = (id: string) =>
    start(async () => {
      const r = await removeMyCredential(id);
      if (r.ok) router.refresh();
      else setError(clinicaError(r.error));
    });

  return (
    <section className="space-y-3 rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Títulos y certificaciones</h2>
          <p className="text-sm text-neutral-500">Sumá todos tus títulos, diplomas y cursos. Podés escribirlos y/o adjuntar el archivo.</p>
        </div>
        {!adding && (
          <button type="button" onClick={() => setAdding(true)} aria-label="Agregar título o certificación" className={ghostBtn}>
            <Plus className="size-4" aria-hidden="true" /> Agregar
          </button>
        )}
      </div>

      {adding && <AddForm onDone={() => setAdding(false)} />}

      {credentials.length === 0 && !adding && <p className="text-sm text-neutral-500">Todavía no cargaste ninguno.</p>}
      <ul className="space-y-2">
        {credentials.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 rounded-lg bg-neutral-50 px-3 py-2">
            <GraduationCap className="size-4 shrink-0 text-neutral-500" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{c.title}</p>
              <p className="truncate text-xs text-neutral-500">
                {[c.institution, c.year].filter(Boolean).join(" · ") || "Sin más datos"}
                {c.file && (
                  <span className="inline-flex items-center gap-1">
                    {" · "}
                    <FileText className="size-3" aria-hidden="true" /> {c.file.name}
                  </span>
                )}
              </p>
            </div>
            {c.file && (
              <button type="button" onClick={() => open(c.id)} disabled={pending} className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium hover:bg-neutral-50 disabled:opacity-50">
                <ExternalLink className="size-3.5" aria-hidden="true" /> Ver
              </button>
            )}
            <HoldToConfirmButton label="Eliminar" pending={pending} onConfirm={() => remove(c.id)} />
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
