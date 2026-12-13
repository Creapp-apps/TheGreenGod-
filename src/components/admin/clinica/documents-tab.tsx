"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Download, FileText, Loader2, Plus, X } from "lucide-react";
import { createDocument, type ClinicalFile, type ClinicalDocument } from "@/app/admin/clinica/actions";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { Select } from "@/components/admin/ui/select";
import { BODY_VARS, renderBody } from "@/lib/clinica/logic";
import { clinicaError, fmtDateTime, fmtDay, ghostBtn, inputCls, labelCls, primaryBtn } from "./messages";

const KIND_LABEL: Record<ClinicalDocument["kind"], string> = { receta: "Receta", certificado: "Certificado", indicaciones: "Indicaciones" };

function NewDocumentDialog({ memberId, file, vars, onClose }: { memberId: string; file: ClinicalFile; vars: Record<string, string>; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<ClinicalDocument["kind"]>("receta");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tplId, setTplId] = useState("");

  function pickTemplate(id: string) {
    setTplId(id);
    const t = file.docTemplates.find((x) => x.id === id);
    if (t) {
      setBody(renderBody(t.body ?? "", vars));
      setTitle((p) => p || t.name);
    }
  }

  return (
    <AnimatedModal onClose={onClose} label="Nuevo documento" maxWidth="max-w-xl" busy={pending}>
      {(close) => (
        <form
          className="space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            start(async () => {
              const res = await createDocument(memberId, { kind, title, body });
              if (!res.ok) return setError(clinicaError(res.error));
              close(() => {
                router.refresh();
                window.open(`/admin/clinica/documentos/${res.id}/pdf`, "_blank", "noopener,noreferrer");
              });
            });
          }}
        >
          <div className="flex items-start justify-between">
            <h2 className="text-lg font-semibold">Nuevo documento</h2>
            <button type="button" onClick={close} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
              <X className="size-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <span className={labelCls}>Tipo</span>
              <Select aria-label="Tipo" value={kind} onChange={(v) => setKind(v as ClinicalDocument["kind"])} options={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))} />
            </div>
            {file.docTemplates.length > 0 && (
              <div>
                <span className={labelCls}>Modelo</span>
                <Select aria-label="Modelo" value={tplId} onChange={pickTemplate} options={[{ value: "", label: "En blanco" }, ...file.docTemplates.map((t) => ({ value: t.id, label: t.name }))]} />
              </div>
            )}
          </div>
          <label className="block">
            <span className={labelCls}>Título</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} required maxLength={160} placeholder="Ej.: Certificado de tratamiento" />
          </label>
          <label className="block">
            <span className={labelCls}>Texto</span>
            <textarea rows={10} value={body} onChange={(e) => setBody(e.target.value)} className={inputCls} required maxLength={8000} />
          </label>
          <p className="text-xs text-neutral-500">
            Se emite con tu firma y no se puede modificar después. Datos disponibles en los modelos: {BODY_VARS.map((v) => `{{${v}}}`).join(", ")}.
          </p>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={close} disabled={pending} className={ghostBtn}>
              Cancelar
            </button>
            <button type="submit" disabled={pending} className={primaryBtn}>
              {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Emitir documento
            </button>
          </div>
        </form>
      )}
    </AnimatedModal>
  );
}

export function DocumentsTab({ memberId, file, vars }: { memberId: string; file: ClinicalFile; vars: Record<string, string> | null }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <FileText className="size-4" aria-hidden="true" /> Recetas y certificados
        </h2>
        {file.canWrite && file.hasSignature && vars && (
          <button type="button" onClick={() => setOpen(true)} className={primaryBtn}>
            <Plus className="size-4" aria-hidden="true" /> Nuevo documento
          </button>
        )}
      </div>
      {file.canWrite && !file.hasSignature && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">Para emitir documentos primero cargá tu firma profesional.</span>
          <Link href="/admin/configuracion?tab=firma" className={ghostBtn}>
            Cargar mi firma
          </Link>
        </div>
      )}
      {file.documents.length === 0 ? (
        <p className="text-sm italic text-neutral-500">Todavía no se emitió ningún documento.</p>
      ) : (
        <ul className="space-y-2">
          {file.documents.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200/70 bg-white px-4 py-3 shadow-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">{d.title}</p>
                <p className="text-xs text-neutral-500">
                  {KIND_LABEL[d.kind]} · {fmtDay(d.issued_on)}
                  {d.doctor_name && ` · ${d.doctor_name}`}
                  {` · escrito el ${fmtDateTime(d.created_at)}`}
                </p>
              </div>
              <a href={`/admin/clinica/documentos/${d.id}/pdf`} target="_blank" rel="noopener noreferrer" className={ghostBtn}>
                <Download className="size-4" aria-hidden="true" /> Ver PDF
              </a>
            </li>
          ))}
        </ul>
      )}
      {open && vars && <NewDocumentDialog memberId={memberId} file={file} vars={vars} onClose={() => setOpen(false)} />}
    </div>
  );
}
