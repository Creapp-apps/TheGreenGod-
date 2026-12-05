"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Paperclip, X } from "lucide-react";
import { addAttachment, createEvolution, updateEvolution, type ClinicalTemplate, type Evolution } from "@/app/admin/clinica/actions";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { Checkbox } from "@/components/admin/ui/checkbox";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { Select } from "@/components/admin/ui/select";
import { ATTACHMENT_MAX_BYTES, DEFAULT_FOLLOW_UP_MONTHS, FOLLOW_UP_MONTHS } from "@/lib/clinica/logic";
import type { AiSummary } from "@/lib/clinica/audio-ai";
import { AudioRecorder } from "./audio-recorder";
import { clinicaError, ghostBtn, inputCls, labelCls, primaryBtn } from "./messages";

type Draft = {
  title: string;
  evolved_on: string;
  eva: string;
  adverse: string;
  notes: string;
  templateId: string;
  data: Record<string, unknown>;
  months: string; // "" = sin control
  ai: AiSummary | null;
};

const draftKey = (memberId: string) => `evo-draft:${memberId}`;

function emptyDraft(today: string): Draft {
  return { title: "", evolved_on: today, eva: "", adverse: "", notes: "", templateId: "", data: {}, months: String(DEFAULT_FOLLOW_UP_MONTHS), ai: null };
}

function fromEvolution(e: Evolution): Draft {
  return {
    title: e.title,
    evolved_on: e.evolved_on,
    eva: e.eva_score == null ? "" : String(e.eva_score),
    adverse: e.adverse_effects ?? "",
    notes: e.notes ?? "",
    templateId: e.template_id ?? "",
    data: e.template_data,
    months: "", // al editar, vacío = conservar el control programado
    ai: e.ai_summary,
  };
}

function loadDraft(memberId: string, today: string): Draft {
  try {
    const raw = window.localStorage.getItem(draftKey(memberId));
    return raw ? { ...emptyDraft(today), ...(JSON.parse(raw) as Partial<Draft>) } : emptyDraft(today);
  } catch {
    return emptyDraft(today);
  }
}

function summaryText(s: AiSummary): string {
  return [s.motivo && `Motivo: ${s.motivo}`, s.sintomas && `Síntomas: ${s.sintomas}`, s.observaciones && `Observaciones: ${s.observaciones}`, s.recomendaciones && `Recomendaciones: ${s.recomendaciones}`]
    .filter(Boolean)
    .join("\n");
}

/** Alta y edición de una evolución, en panel lateral. El borrador del alta se guarda solo en este navegador. */
export function EvolutionDialog({
  memberId,
  today,
  templates,
  aiEnabled,
  evolution,
  onClose,
}: {
  memberId: string;
  today: string;
  templates: ClinicalTemplate[];
  aiEnabled: boolean;
  evolution?: Evolution;
  onClose: () => void;
}) {
  const router = useRouter();
  const editing = !!evolution;
  const [d, setD] = useState<Draft>(() => (evolution ? fromEvolution(evolution) : loadDraft(memberId, today)));
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const tpl = templates.find((t) => t.id === d.templateId);

  // Autoguardado del borrador (solo en alta) y aviso al cerrar la pestaña con cambios sin guardar.
  const dirty = !editing && (d.title || d.notes || d.adverse || d.eva) !== "";
  useEffect(() => {
    if (editing) return;
    const t = setTimeout(() => {
      try {
        if (dirty) window.localStorage.setItem(draftKey(memberId), JSON.stringify(d));
      } catch {
        /* sin almacenamiento disponible */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [d, dirty, editing, memberId]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }));

  function applyAi(s: AiSummary) {
    setD((p) => ({
      ...p,
      ai: s,
      notes: [p.notes, summaryText(s)].filter(Boolean).join(p.notes ? "\n\n" : ""),
      eva: p.eva === "" && s.eva != null ? String(s.eva) : p.eva,
      title: p.title || (s.motivo ? s.motivo.slice(0, 80) : "Consulta"),
    }));
  }

  function submit(close: (after?: unknown) => void) {
    setError(null);
    const bad = files.find((f) => f.size > ATTACHMENT_MAX_BYTES);
    if (bad) return setError(clinicaError("archivo_grande"));
    start(async () => {
      const input = {
        title: d.title,
        evolved_on: d.evolved_on,
        eva_score: d.eva === "" ? null : Number(d.eva),
        adverse_effects: d.adverse,
        notes: d.notes,
        template_id: editing ? undefined : d.templateId || null,
        template_data: d.data,
        follow_up_months: d.months === "" ? (editing ? undefined : null) : Number(d.months),
        ai_summary: d.ai,
      };
      let id: string;
      if (editing) {
        const res = await updateEvolution(evolution.id, input);
        if (!res.ok) return setError(clinicaError(res.error));
        id = evolution.id;
      } else {
        const res = await createEvolution(memberId, input);
        if (!res.ok) return setError(clinicaError(res.error));
        id = res.id;
      }
      let failed = 0;
      for (const f of files) {
        const fd = new FormData();
        fd.set("file", f);
        const r = await addAttachment(id, fd);
        if (!r.ok) failed++;
      }
      try {
        window.localStorage.removeItem(draftKey(memberId));
      } catch {
        /* nada */
      }
      close(() => router.refresh());
      if (failed) console.warn(`[clinica] ${failed} adjunto(s) no se pudieron subir`);
    });
  }

  return (
    <AnimatedModal onClose={onClose} label={editing ? "Editar evolución" : "Nueva evolución"} maxWidth="max-w-xl" busy={pending}>
      {(close) => (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(close);
          }}
          className="space-y-4 p-5"
        >
          <div className="flex items-start justify-between">
            <h2 className="text-lg font-semibold">{editing ? "Editar evolución" : "Nueva evolución"}</h2>
            <button type="button" onClick={close} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
              <X className="size-4" />
            </button>
          </div>

          {aiEnabled && !editing && <AudioRecorder onResult={applyAi} />}

          <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
            <label className="block">
              <span className={labelCls}>Título</span>
              <input value={d.title} onChange={(e) => set("title", e.target.value)} className={inputCls} required maxLength={160} placeholder="Ej.: Control mensual" />
            </label>
            <div>
              <span className={labelCls}>Fecha</span>
              <DatePicker value={d.evolved_on} onChange={(v) => set("evolved_on", v)} clearable={false} aria-label="Fecha de la evolución" />
            </div>
          </div>

          {!editing && templates.length > 0 && (
            <div>
              <span className={labelCls}>Plantilla (opcional)</span>
              <Select
                aria-label="Plantilla"
                value={d.templateId}
                onChange={(v) => setD((p) => ({ ...p, templateId: v, data: {} }))}
                options={[{ value: "", label: "Sin plantilla" }, ...templates.map((t) => ({ value: t.id, label: t.name }))]}
              />
            </div>
          )}

          {tpl && (
            <fieldset className="space-y-3 rounded-xl border border-neutral-200 p-3">
              <legend className="px-1 text-xs font-medium text-neutral-600">{tpl.name}</legend>
              {tpl.fields.map((f) => (
                <div key={f.id}>
                  {f.type === "checkbox" ? (
                    <Checkbox
                      label={f.label}
                      checked={d.data[f.id] === true}
                      onChange={(e) => setD((p) => ({ ...p, data: { ...p.data, [f.id]: e.target.checked } }))}
                    />
                  ) : (
                    <>
                      <span className={labelCls}>
                        {f.label}
                        {f.required && " *"}
                      </span>
                      {f.type === "textarea" ? (
                        <textarea rows={3} className={inputCls} value={String(d.data[f.id] ?? "")} onChange={(e) => setD((p) => ({ ...p, data: { ...p.data, [f.id]: e.target.value } }))} />
                      ) : f.type === "select" ? (
                        <Select aria-label={f.label} value={String(d.data[f.id] ?? "")} onChange={(v) => setD((p) => ({ ...p, data: { ...p.data, [f.id]: v } }))} options={[{ value: "", label: "Seleccionar" }, ...(f.options ?? []).map((o) => ({ value: o, label: o }))]} />
                      ) : f.type === "date" ? (
                        <DatePicker value={String(d.data[f.id] ?? "")} onChange={(v) => setD((p) => ({ ...p, data: { ...p.data, [f.id]: v } }))} aria-label={f.label} />
                      ) : f.type === "eva" ? (
                        <input type="number" min={0} max={10} className={inputCls} value={String(d.data[f.id] ?? "")} onChange={(e) => setD((p) => ({ ...p, data: { ...p.data, [f.id]: e.target.value } }))} />
                      ) : (
                        <input className={inputCls} value={String(d.data[f.id] ?? "")} onChange={(e) => setD((p) => ({ ...p, data: { ...p.data, [f.id]: e.target.value } }))} />
                      )}
                    </>
                  )}
                </div>
              ))}
            </fieldset>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={labelCls}>Dolor actual (EVA 0–10)</span>
              <input type="number" min={0} max={10} step={1} value={d.eva} onChange={(e) => set("eva", e.target.value)} className={inputCls} />
            </label>
            <div>
              <span className={labelCls}>{editing ? "Reprogramar próximo control" : "Próximo control"}</span>
              <Select
                aria-label="Próximo control"
                value={d.months}
                onChange={(v) => set("months", v)}
                options={[
                  { value: "", label: editing ? "Mantener el actual" : "Sin control programado" },
                  ...FOLLOW_UP_MONTHS.map((m) => ({ value: String(m), label: m === 1 ? "En 1 mes" : `En ${m} meses` })),
                ]}
              />
            </div>
          </div>

          <label className="block">
            <span className={labelCls}>Efectos adversos</span>
            <textarea rows={2} value={d.adverse} onChange={(e) => set("adverse", e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className={labelCls}>Notas de la evolución</span>
            <textarea rows={5} value={d.notes} onChange={(e) => set("notes", e.target.value)} className={inputCls} />
          </label>

          <div className="space-y-2">
            <input ref={fileRef} type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => setFiles((p) => [...p, ...Array.from(e.target.files ?? [])])} />
            <button type="button" onClick={() => fileRef.current?.click()} className={ghostBtn}>
              <Paperclip className="size-4" aria-hidden="true" /> Adjuntar estudios o imágenes
            </button>
            {files.length > 0 && (
              <ul className="space-y-1 text-sm">
                {files.map((f, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 rounded-lg bg-neutral-50 px-3 py-1.5">
                    <span className="truncate">{f.name}</span>
                    <button type="button" aria-label={`Quitar ${f.name}`} onClick={() => setFiles((p) => p.filter((_, j) => j !== i))} className="text-neutral-500 hover:text-red-700">
                      <X className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={close} disabled={pending} className={ghostBtn}>
              Cancelar
            </button>
            <button type="submit" disabled={pending} className={primaryBtn}>
              {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {editing ? "Guardar cambios" : "Guardar evolución"}
            </button>
          </div>
        </form>
      )}
    </AnimatedModal>
  );
}
